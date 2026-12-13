import { describe, expect, it } from "vitest";
import { videoExt } from "../src/modules/backgrounds";

describe("background videos", () => {
  it("recognises webm and mp4 by their first bytes", () => {
    expect(videoExt(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe("webm");
    expect(videoExt(Buffer.from("\0\0\0\x18ftypmp42\0\0\0\0", "latin1"))).toBe("mp4");
    expect(videoExt(Buffer.from("not a video at all"))).toBeNull();
  });
});
