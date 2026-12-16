package com.mwp.connect;

import java.net.URI;
import java.net.URISyntaxException;

/** Match the parsed HTTPS origin. User info, host suffixes and alternate ports are rejected. */
final class TrustedOrigin {
    private final URI base;

    TrustedOrigin(String origin) {
        this.base = URI.create(origin);
        if (!"https".equals(base.getScheme()) || base.getHost() == null
                || base.getRawUserInfo() != null || base.getRawQuery() != null
                || base.getRawFragment() != null || !base.getRawPath().isEmpty()) {
            throw new IllegalArgumentException("Expected an HTTPS origin");
        }
    }

    boolean matches(String url) {
        if (url == null) return false;
        try {
            URI candidate = new URI(url);
            return "https".equalsIgnoreCase(candidate.getScheme())
                    && base.getHost().equalsIgnoreCase(candidate.getHost())
                    && candidate.getRawUserInfo() == null
                    && !candidate.getRawAuthority().endsWith(":")
                    && port(base) == port(candidate);
        } catch (URISyntaxException ignored) {
            return false;
        }
    }

    private static int port(URI uri) {
        return uri.getPort() == -1 ? 443 : uri.getPort();
    }
}
