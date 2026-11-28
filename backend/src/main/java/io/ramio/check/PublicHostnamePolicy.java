package io.ramio.check;

/** Domain syntax checks do not perform DNS; resolved addresses are validated by PublicDnsResolver. */
final class PublicHostnamePolicy {
    private PublicHostnamePolicy() {}

    static boolean isDomain(String host) {
        if (host == null || host.length() > 253 || host.endsWith(".")
                || !host.matches("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?")) return false;
        // Exclude local naming conventions and reverse-DNS namespaces even before lookup.
        for (String suffix : new String[]{"localhost", "local", "internal", "lan", "home", "arpa", "onion"}) {
            if (host.equals(suffix) || host.endsWith("." + suffix)) return false;
        }
        return true;
    }
}
