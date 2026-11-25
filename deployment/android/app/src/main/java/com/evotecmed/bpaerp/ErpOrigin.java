package com.evotecmed.bpaerp;

import java.net.URI;
import java.net.URISyntaxException;

final class ErpOrigin {
    static final String HTTPS = "https://erp.evotecmed.com";

    private ErpOrigin() {}

    static boolean allows(String url) {
        if (url == null) return false;
        try {
            URI uri = new URI(url);
            return "https".equalsIgnoreCase(uri.getScheme())
                    && "erp.evotecmed.com".equalsIgnoreCase(uri.getHost())
                    && uri.getRawUserInfo() == null
                    && (uri.getPort() == -1 || uri.getPort() == 443);
        } catch (URISyntaxException invalid) {
            return false;
        }
    }
}
