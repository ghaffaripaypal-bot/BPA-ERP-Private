package com.evotecmed.bpaerp;

import java.util.Map;
import java.util.regex.Pattern;

final class PushNotice {
    private static final Pattern ID = Pattern.compile("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}");
    final String eventId;
    final String category;
    final String bindingId;
    private final String kind;

    private PushNotice(String eventId, String category, String bindingId, String kind) {
        this.eventId = eventId;
        this.category = category;
        this.bindingId = bindingId;
        this.kind = kind == null ? "" : kind;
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
        return new PushNotice(event, category, binding, payload.get("kind"));
    }


    int titleResource() {
        if ("approval".equals(category)) return R.string.push_title_approval;
        return switch (kind) {
            case "daily-submission" -> R.string.push_kind_daily_submission;
            case "daily-discussion" -> R.string.push_kind_daily_discussion;
            case "direct-message" -> R.string.push_kind_direct_message;
            case "group-mention" -> R.string.push_kind_group_mention;
            case "daily-overdue" -> R.string.push_kind_daily_overdue;
            case "purchase-delay" -> R.string.push_kind_purchase_delay;
            case "assigned-discrepancy" -> R.string.push_kind_assigned_discrepancy;
            case "task-followup" -> R.string.push_kind_task_followup;
            default -> R.string.push_title_action;
        };
    }
    static String url(String dashboardUrl, String eventId) {
        if (!isId(eventId) || !ErpOrigin.allows(dashboardUrl)) return null;
        return ErpOrigin.HTTPS + "/?nativeNotice=" + eventId;
    }
}
