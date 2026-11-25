package com.evotecmed.bpaerp;

import java.util.Map;
import java.util.regex.Pattern;

final class PushNotice {
    private static final Pattern ID = Pattern.compile("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}");
    final String eventId;
    final String category;
    final String bindingId;

    private PushNotice(String eventId, String category, String bindingId) {
        this.eventId = eventId;
        this.category = category;
        this.bindingId = bindingId;
    }

    static boolean isId(String value) {
        return value != null && ID.matcher(value).matches();
    }

    static PushNotice parse(Map<String, String> payload, String currentBinding) {
        String event = payload.get("eventId");
        String category = payload.get("category");
        String binding = payload.get("bindingId");
        if (!isId(event) || !isId(binding) || !binding.equals(currentBinding)
                || (!"action".equals(category) && !"approval".equals(category))) return null;
        return new PushNotice(event, category, binding);
    }

    static String url(String dashboardUrl, String eventId) {
        if (!isId(eventId) || !ErpOrigin.allows(dashboardUrl)) return null;
        return ErpOrigin.HTTPS + "/?nativeNotice=" + eventId;
    }
}
