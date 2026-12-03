import { describe, expect, it } from "vitest";
import {
  isInternalHostName,
  isIpAddress,
  isPublicIp,
  parseIpv4,
  parseIpv6,
} from "@/spec";

// P7.8: which addresses the server may call. Pure, so the AI settings form
// (P3.7a, in the browser) and the scraper (on the server) share one list.

describe("parseIpv4", () => {
  it("reads a dotted quad", () => {
    expect(parseIpv4("192.168.1.20")).toEqual([192, 168, 1, 20]);
    expect(parseIpv4("0.0.0.0")).toEqual([0, 0, 0, 0]);
  });

  it.each([
    "256.1.1.1",
    "1.2.3",
    "1.2.3.4.5",
    "01.2.3.4",
    "a.b.c.d",
    "",
    "1.2.3.-4",
  ])("refuses %j", (text) => {
    expect(parseIpv4(text)).toBeNull();
  });
});

describe("parseIpv6", () => {
  it.each([
    ["::", [0, 0, 0, 0, 0, 0, 0, 0]],
    ["::1", [0, 0, 0, 0, 0, 0, 0, 1]],
    [
      "2001:db8::8a2e:370:7334",
      [0x2001, 0xdb8, 0, 0, 0, 0x8a2e, 0x370, 0x7334],
    ],
    ["fe80::", [0xfe80, 0, 0, 0, 0, 0, 0, 0]],
    ["1:2:3:4:5:6:7:8", [1, 2, 3, 4, 5, 6, 7, 8]],
    ["::ffff:10.0.0.1", [0, 0, 0, 0, 0, 0xffff, 0x0a00, 0x0001]],
    ["[::ffff:7f00:1]", [0, 0, 0, 0, 0, 0xffff, 0x7f00, 0x0001]],
    ["2606:4700::", [0x2606, 0x4700, 0, 0, 0, 0, 0, 0]],
  ])("reads %s", (text, hextets) => {
    expect(parseIpv6(text)).toEqual(hextets);
  });

  it.each([
    "",
    ":",
    ":::",
    "1::2::3",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4:5:6:7",
    "12345::",
    "g::1",
    "fe80::1%eth0",
    "::ffff:300.0.0.1",
    "1.2.3.4",
  ])("refuses %j", (text) => {
    expect(parseIpv6(text)).toBeNull();
  });
});

describe("isPublicIp", () => {
  it.each([
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "127.255.0.9",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.0.1",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
  ])("refuses the private or reserved IPv4 %s", (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  it.each([
    "::",
    "::1",
    "[::1]",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "[::ffff:a9fe:a9fe]",
    "::ffff:10.0.0.1",
    "::ffff:0:10.0.0.1",
    "::10.0.0.1",
    "64:ff9b::a00:1",
    "64:ff9b:1::1",
    "100::1",
    "2001::1",
    "2001:db8::1",
    "2001:10::1",
    "2002:a00:1::1",
    "2002:7f00:1::",
    "3fff::1",
    "5f00::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "febf::1",
    "fec0::1",
    "ff02::1",
    "ff05::2",
    "1::1",
  ])("refuses the private, reserved or mapped IPv6 %s", (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  it.each([
    "1.1.1.1",
    "8.8.8.8",
    "93.184.215.14",
    "100.63.255.255",
    "100.128.0.0",
    "172.15.255.255",
    "172.32.0.0",
    "169.253.255.255",
    "192.0.1.1",
    "192.169.0.1",
    "198.17.255.255",
    "198.20.0.0",
    "223.255.255.255",
    "11.0.0.1",
    "2606:4700:4700::1111",
    "[2a00:1450:4009:81f::200e]",
    "2001:4860:4860::8888",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2002:808:808::1",
    "2001:200::1",
  ])("allows the public address %s", (ip) => {
    expect(isPublicIp(ip)).toBe(true);
  });

  it("is false for anything that is not an IP address", () => {
    for (const text of ["example.com", "localhost", "", "1.2.3", "[::1"]) {
      expect(isPublicIp(text)).toBe(false);
    }
  });
});

describe("isIpAddress", () => {
  it("tells an address from a name", () => {
    expect(isIpAddress("10.0.0.1")).toBe(true);
    expect(isIpAddress("[fe80::1]")).toBe(true);
    expect(isIpAddress("::1")).toBe(true);
    expect(isIpAddress("example.com")).toBe(false);
    expect(isIpAddress("10.0.0.1.nip.io")).toBe(false);
  });
});

describe("isInternalHostName", () => {
  it.each([
    "localhost",
    "LOCALHOST",
    "localhost.",
    "app.localhost",
    "intranet",
    "db",
    "metadata.google.internal",
    "printer.local",
    "nas.localdomain",
    "router.lan",
    "wiki.intranet",
    "files.corp",
    "box.home.arpa",
    "x.invalid",
    "",
  ])("refuses the internal-only name %j", (name) => {
    expect(isInternalHostName(name)).toBe(true);
  });

  it.each([
    "example.com",
    "www.example.co.uk",
    "bakery.example",
    "localhost.example.com",
    "internal.example.com",
    "xn--bcher-kva.example",
  ])("allows the public name %s", (name) => {
    expect(isInternalHostName(name)).toBe(false);
  });
});
