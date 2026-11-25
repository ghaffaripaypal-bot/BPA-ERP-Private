package com.evotecmed.bpaerp;

import org.junit.Test;

import java.util.Map;

import static org.junit.Assert.*;

public final class PushNoticeTest {
    private static final String EVENT = "87aed536-8b4c-4980-9e23-8e12f9626846";
    private static final String ACTIVE = "dbf34a88-71d5-424f-85d3-279a0dd93dc9";
    private static final String PREVIOUS = "a2a820ab-3f85-4659-ad1b-05db34fb3994";

    @Test
    public void acceptsOnlyAnAllowedCategoryBoundToTheCurrentAccount() {
        PushNotice notice = PushNotice.parse(Map.of("eventId", EVENT, "category", "approval", "bindingId", ACTIVE), ACTIVE);
        assertNotNull(notice);
        assertEquals(EVENT, notice.eventId);
        assertEquals("approval", notice.category);
        assertEquals(ACTIVE, notice.bindingId);
        assertNull(PushNotice.parse(Map.of("eventId", EVENT, "category", "chat", "bindingId", ACTIVE), ACTIVE));
        assertNull(PushNotice.parse(Map.of("eventId", EVENT, "category", "action", "bindingId", PREVIOUS), ACTIVE));
        assertNull(PushNotice.parse(Map.of("eventId", EVENT, "category", "action", "bindingId", ACTIVE), null));
    }

    @Test
    public void routesAnOpaqueIdThroughTheFixedErpDestination() {
        String dashboard = "https://erp.evotecmed.com/?view=dashboard";
        assertEquals("https://erp.evotecmed.com/?nativeNotice=" + EVENT, PushNotice.url(dashboard, EVENT));
        assertNull(PushNotice.url(dashboard, "invoice"));
        assertNull(PushNotice.url(dashboard, ""));
        assertNull(PushNotice.url("https://another.example/", EVENT));
    }

    @Test
    public void displaysTheSpecificTypeWithoutRequiringPrivateRecordData() {
        PushNotice digest = PushNotice.parse(Map.of("eventId", EVENT, "category", "action", "bindingId", ACTIVE,
                "kind", "daily-overdue"), ACTIVE);
        assertNotNull(digest);
        assertEquals(R.string.push_kind_daily_overdue, digest.titleResource());
        PushNotice legacy = PushNotice.parse(Map.of("eventId", EVENT, "category", "approval", "bindingId", ACTIVE), ACTIVE);
        assertNotNull(legacy);
        assertEquals(R.string.push_title_approval, legacy.titleResource());
    }

    @Test
    public void eachExtendedKindHasItsOwnVerifiedTitleAndAnUnknownKindIsCompatible() {
        Map<String, Integer> titles = Map.of(
                "daily-submission", R.string.push_kind_daily_submission,
                "daily-discussion", R.string.push_kind_daily_discussion,
                "direct-message", R.string.push_kind_direct_message,
                "group-mention", R.string.push_kind_group_mention,
                "daily-overdue", R.string.push_kind_daily_overdue,
                "purchase-delay", R.string.push_kind_purchase_delay,
                "assigned-discrepancy", R.string.push_kind_assigned_discrepancy,
                "task-followup", R.string.push_kind_task_followup);
        titles.forEach((kind, title) -> {
            PushNotice notice = PushNotice.parse(Map.of("eventId", EVENT, "category", "action", "bindingId", ACTIVE,
                    "kind", kind), ACTIVE);
            assertNotNull(notice);
            assertEquals(title.intValue(), notice.titleResource());
        });
        PushNotice fallback = PushNotice.parse(Map.of("eventId", EVENT, "category", "action", "bindingId", ACTIVE,
                "kind", "future-notice-kind"), ACTIVE);
        assertNotNull(fallback);
        assertEquals(R.string.push_title_action, fallback.titleResource());
    }
}
