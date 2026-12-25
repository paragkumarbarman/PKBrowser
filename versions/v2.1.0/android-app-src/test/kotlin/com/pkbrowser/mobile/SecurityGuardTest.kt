package com.pkbrowser.mobile

import com.pkbrowser.mobile.security.SecurityGuard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress

class SecurityGuardTest {
    @Test
    fun urlValidation_blocksUnsafeSchemesAndCredentials() {
        assertTrue(SecurityGuard.isAllowedWebNavigation("https://www.google.com"))
        assertFalse(SecurityGuard.isAllowedWebNavigation("file:///etc/passwd"))
        assertFalse(SecurityGuard.isAllowedWebNavigation("javascript:alert(1)"))
        assertFalse(SecurityGuard.isAllowedWebNavigation("intent://scan/#Intent;end"))
    }

    @Test
    fun filenameSanitizer_stripsTraversalAndBidi() {
        assertEquals("payload.apk", SecurityGuard.sanitizeFilename("../../payload.apk"))
        assertEquals("invoicecod.exe", SecurityGuard.sanitizeFilename("invoice\u202Ecod.exe"))
    }

    @Test
    fun ssrfGuard_identifiesPrivateAddresses() {
        assertTrue(SecurityGuard.isPrivateOrReservedAddress(InetAddress.getByName("127.0.0.1")))
        assertTrue(SecurityGuard.isPrivateOrReservedAddress(InetAddress.getByName("192.168.1.5")))
        assertTrue(SecurityGuard.isPrivateOrReservedAddress(InetAddress.getByName("169.254.169.254")))
        assertFalse(SecurityGuard.isPrivateOrReservedAddress(InetAddress.getByName("8.8.8.8")))
    }

    @Test
    fun semverCompare_worksCorrectly() {
        assertTrue(SecurityGuard.compareSemver("2.1.0", "2.0.0") > 0)
        assertEquals(0, SecurityGuard.compareSemver("v2.0.0", "2.0.0"))
    }

    @Test
    fun trackerAndSubresourceSsrf_blockedProperly() {
        assertTrue(SecurityGuard.isBlockedTrackerOrSubresourceSSRF("http://169.254.169.254/latest/meta-data/", "example.com"))
        assertTrue(SecurityGuard.isBlockedTrackerOrSubresourceSSRF("http://127.0.0.1:8080/admin", "evil.example"))
        assertTrue(SecurityGuard.isBlockedTrackerOrSubresourceSSRF("https://www.google-analytics.com/analytics.js", "example.com"))
        assertFalse(SecurityGuard.isBlockedTrackerOrSubresourceSSRF("https://github.com/paragkumarbarman", "github.com"))
        assertEquals("abc", SecurityGuard.sanitizeHeaderValue("a\r\nb\nc"))
    }
}
