// Rendezvous helpers that are not part of a session: online-state queries for
// the peer list (src/rendezvous_mediator.rs query_online_states).
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { OnlineRequestSchema, RendezvousMessageSchema } from "./proto/rendezvous_pb";
import { buildWsUrlCandidates, connectFirst, pageIsHttps } from "./transport/ws";
import { apiServer, myId, rendezvousServer } from "./config";

export interface OnlineStates {
  onlines: string[];
  offlines: string[];
}

const MAX_QUERY_CHUNK = 2000;

export async function queryOnlines(ids: string[]): Promise<OnlineStates> {
  if (ids.length === 0) return { onlines: [], offlines: [] };
  const host = rendezvousServer();
  if (!host) return { onlines: [], offlines: ids };
  const secure = pageIsHttps() || apiServer().toLowerCase().startsWith("https");
  const candidates = buildWsUrlCandidates(host, "id", { secure });
  const onlines: string[] = [];
  const offlines: string[] = [];
  // Open one WebSocket per chunk so older hbbs versions that close after a
  // single OnlineResponse also work cleanly.
  for (let start = 0; start < ids.length; start += MAX_QUERY_CHUNK) {
    const chunk = ids.slice(start, start + MAX_QUERY_CHUNK);
    const ws = await connectFirst(candidates, 10_000);
    try {
      const msg = create(RendezvousMessageSchema, {});
      msg.union = { case: "onlineRequest", value: create(OnlineRequestSchema, { id: myId(), peers: chunk }) };
      ws.send(toBinary(RendezvousMessageSchema, msg));
      const raw = await ws.next(10_000);
      const resp = fromBinary(RendezvousMessageSchema, raw);
      if (resp.union.case !== "onlineResponse") {
        offlines.push(...chunk);
        continue;
      }
      const states = resp.union.value.states;
      // src/client.rs: bit_value = 0x01 << (7 - i % 8), i.e. MSB first per byte.
      chunk.forEach((id, i) => {
        const byte = states[i >> 3] ?? 0;
        if (byte & (1 << (7 - (i & 7)))) onlines.push(id);
        else offlines.push(id);
      });
    } finally {
      ws.close();
    }
  }
  return { onlines, offlines };
}
