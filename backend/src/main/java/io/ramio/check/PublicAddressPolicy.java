package io.ramio.check;

import java.net.InetAddress;

/** Conservative public-unicast policy; special-use and translation ranges fail closed. */
public final class PublicAddressPolicy {
    private PublicAddressPolicy() {}

    public static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] bytes = address.getAddress();
        int a = bytes[0] & 255;
        int b = bytes[1] & 255;
        int c = bytes[2] & 255;
        if (bytes.length == 4) {
            return !(a == 0 || a == 10 || a == 127 || a >= 224
                    || (a == 100 && b >= 64 && b <= 127)
                    || (a == 169 && b == 254)
                    || (a == 172 && b >= 16 && b <= 31)
                    || (a == 192 && (b == 168 || (b == 0 && (c == 0 || c == 2)) || (b == 88 && c == 99)))
                    || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
                    || (a == 203 && b == 0 && c == 113));
        }
        if (bytes.length != 16 || (a & 0xe0) != 0x20) return false;
        // IETF special-use space, documentation, Teredo and 6to4 are not monitor targets.
        return !((a == 0x20 && b == 0x01 && (c & 0xfe) == 0)
                || (a == 0x20 && b == 0x01 && c == 0x0d && (bytes[3] & 255) == 0xb8)
                || (a == 0x20 && b == 0x02)
                || (a == 0x3f && b == 0xff && (c & 0xf0) == 0));
    }
}
