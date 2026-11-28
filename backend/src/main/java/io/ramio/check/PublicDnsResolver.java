package io.ramio.check;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Locale;
import org.apache.hc.client5.http.DnsResolver;
import org.springframework.stereotype.Component;

@Component
public class PublicDnsResolver implements DnsResolver {
    private final MonitorProperties properties;

    public PublicDnsResolver(MonitorProperties properties) {
        this.properties = properties;
    }

    @Override
    public InetAddress[] resolve(String host) throws UnknownHostException {
        if (!properties.permitsHost(host.toLowerCase(Locale.ROOT))) throw new BlockedTargetException();
        InetAddress[] addresses = lookup(host);
        if (addresses == null || addresses.length == 0) throw new UnknownHostException("No address returned");
        for (InetAddress address : addresses) {
            if (!PublicAddressPolicy.isPublic(address)) throw new BlockedTargetException();
        }
        // The connection operator connects to these exact addresses; it does not resolve again.
        return addresses.clone();
    }

    protected InetAddress[] lookup(String host) throws UnknownHostException {
        return InetAddress.getAllByName(host);
    }

    @Override
    public String resolveCanonicalHostname(String host) {
        return host;
    }
}
