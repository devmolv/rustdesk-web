import { describe, expect, it } from "vitest";
import { isSafeCursorUrl } from "../src/bridge";
import { decompressBounded } from "../src/terminal";

describe("wave 8 security regressions (CR-T-038, CR-T-050)", () => {
  it("CR-T-050: accepts only safe cursor URLs", () => {
    expect(isSafeCursorUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isSafeCursorUrl("blob:https://example.com/abc-123")).toBe(true);
    expect(isSafeCursorUrl("https://cdn.example.com/cur.png")).toBe(false);
    expect(isSafeCursorUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeCursorUrl('data:image/png;base64,a") } body { background:red')).toBe(false);
    expect(isSafeCursorUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(isSafeCursorUrl("blob:https://x.test/a(b).png")).toBe(false);
  });

  it("CR-T-038: decompressBounded returns null for invalid zstd payloads", () => {
    expect(decompressBounded(new Uint8Array([0x00, 0x01, 0x02, 0x03]), 16)).toBeNull();
  });
});
