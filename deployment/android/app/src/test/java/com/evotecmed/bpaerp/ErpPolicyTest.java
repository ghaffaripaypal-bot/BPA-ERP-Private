package com.evotecmed.bpaerp;

import org.junit.Test;
import static org.junit.Assert.*;

public final class ErpPolicyTest {
    @Test
    public void originAllowsDashboardAndSameOriginResources() {
        assertTrue(ErpOrigin.allows("https://erp.evotecmed.com/?view=dashboard"));
        assertTrue(ErpOrigin.allows("https://ERP.EVOTECMED.COM:443/api/files?key=report"));
    }

    @Test
    public void originRejectsExternalHostsAndAlternateSchemes() {
        assertFalse(ErpOrigin.allows(null));
        assertFalse(ErpOrigin.allows("https://another.example/"));
        assertFalse(ErpOrigin.allows("http://erp.evotecmed.com/"));
        assertFalse(ErpOrigin.allows("https://erp.evotecmed.com:444/"));
        assertFalse(ErpOrigin.allows("about:blank"));
    }

    @Test
    public void downloadMetadataKeepsPersianAndExtensionWithNoPathSeparators() {
        assertEquals("گردش انبار.xlsx", ExportFile.name("گردش انبار.xlsx"));
        assertEquals("گزارش_انبار.pdf", ExportFile.name("گزارش/انبار.pdf"));
        assertEquals("BPA-ERP", ExportFile.name(".."));
        assertEquals("a".repeat(108) + ".xlsx", ExportFile.name("a".repeat(140) + ".xlsx"));
    }

    @Test
    public void mimeTypeIsSafeForAndroidPicker() {
        assertEquals("application/json", ExportFile.mime("application/json;charset=utf-8"));
        assertEquals("application/octet-stream", ExportFile.mime("not a MIME type"));
        assertEquals("application/octet-stream", ExportFile.mime(null));
    }
}
