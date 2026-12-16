import { describe, expect, it } from "vitest";
import { addressFromViewerHeader, createNetworkKeyer, networkOf } from "@/adapters/crypto/network-key";

describe("networkOf", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:0db8:0001:0002::/64"],
    ["2001:db8:1:2::9", "2001:0db8:0001:0002::/64"],
    ["2001:db8::1", "2001:0db8:0000:0000::/64"],
    ["[2001:db8::1]", "2001:0db8:0000:0000::/64"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["not an address", "unknown"],
  ])("%s → %s", (address, network) => {
    expect(networkOf(address)).toBe(network);
  });

  it("puts every address in one /64 into the same network", () => {
    expect(networkOf("2001:db8:a:b:1::1")).toBe(networkOf("2001:db8:a:b:ffff:ffff:ffff:ffff"));
  });
});

describe("addressFromViewerHeader", () => {
  it.each([
    ["203.0.113.7:46532", "203.0.113.7"],
    ["[2001:db8::1]:46532", "2001:db8::1"],
    ["2001:db8::1:46532", "2001:db8::1"],
    ["203.0.113.7", "203.0.113.7"],
    ["", "unknown"],
    ["garbage:80", "unknown"],
  ])("%j → %s", (header, address) => {
    expect(addressFromViewerHeader(header)).toBe(address);
  });
});

describe("createNetworkKeyer", () => {
  const key = createNetworkKeyer(Buffer.alloc(32, 7));

  it("never contains the address, and is stable per network", () => {
    const hashed = key("203.0.113.7");
    expect(hashed).not.toContain("203");
    expect(key("203.0.113.7")).toBe(hashed);
    expect(key("2001:db8:a:b::1")).toBe(key("2001:db8:a:b::2"));
    expect(key("203.0.113.8")).not.toBe(hashed);
  });

  it("depends on the secret, so the hash can't be reversed by trying every address", () => {
    expect(createNetworkKeyer(Buffer.alloc(32, 8))("203.0.113.7")).not.toBe(key("203.0.113.7"));
  });
});
