package com.mwp.connect;

/** Pure JVM checks for the URL policy shared by navigation and media permissions. */
public final class TrustedOriginTest {
    private static void expect(TrustedOrigin policy, String url, boolean expected) {
        if (policy.matches(url) != expected) throw new AssertionError("Unexpected origin decision for " + url);
    }

    public static void main(String[] args) {
        TrustedOrigin policy = new TrustedOrigin("https://clinic.example");
        expect(policy, "https://clinic.example", true);
        expect(policy, "https://CLINIC.example:443/app?tab=plan#today", true);
        expect(policy, "https://clinic.example/api/visit", true);
        expect(policy, "https://clinic.example.attacker.example", false);
        expect(policy, "https://clinic.example@elsewhere.example", false);
        expect(policy, "https://other@clinic.example", false);
        expect(policy, "https://clinic.example:8443", false);
        expect(policy, "https://clinic.example:", false);
        expect(policy, "http://clinic.example", false);
        expect(policy, "file:///android_asset/index.html", false);
        expect(policy, "javascript:alert(1)", false);
        expect(policy, "https://sub.clinic.example", false);
        expect(policy, "https://clinic.example./", false);
        expect(policy, "https://clinic.example%2f", false);
        expect(policy, null, false);
        TrustedOrigin custom = new TrustedOrigin("https://clinic.example:4443");
        expect(custom, "https://clinic.example/", false);
        expect(custom, "https://clinic.example:4443/auth", true);
        System.out.println("All 17 origin checks passed");
    }
}
