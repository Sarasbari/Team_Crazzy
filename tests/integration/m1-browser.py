"""Run after the isolated build in docs/m1-pilot.md. Requires Python Playwright and Chrome."""
import os
import re
import subprocess
from playwright.sync_api import sync_playwright

base = "http://127.0.0.1:38913"
fixture = "http://127.0.0.1:38912"
env = dict(os.environ, NIVARAN_QA_BUILD="true", RESOLUTION_ENABLED="false",
           NEXT_PUBLIC_SUPABASE_URL=fixture, NEXT_PUBLIC_SUPABASE_ANON_KEY="isolated",
           SUPABASE_SERVICE_ROLE_KEY="isolated")
db = subprocess.Popen(["node", "--import", "tsx", "tests/integration/m1-fixture.ts"],
                      env=env, stdout=subprocess.PIPE, text=True)
server = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1",
                           "-p", "38913"], env=env, stdout=subprocess.DEVNULL)
try:
    assert db.stdout.readline().strip() == "Ready"
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        ctx = browser.new_context(viewport={"width":390, "height":844})
        protected = False
        def network(route):
            url = route.request.url
            if url.endswith("/analyze"):
                route.fulfill(json=dict(grievance_id=url.split("/")[-2], status="Submitted",
                    workflow_stage="REVIEW_PENDING", identity_hiding=protected, sensitive=protected,
                    summary_en="Leaking pipe near the public library", missing_fields=[]))
            elif url.startswith((base+"/",fixture+"/")):
                route.continue_()
            else:
                route.abort()
        ctx.route("**/*",network)
        page = ctx.new_page()
        page.set_default_timeout(15000)
        page.on("pageerror", lambda error: print(str(error)[:120]))
        page.on("response", lambda r: print(r.status,r.url.split("?")[0]) if r.status>=400 else None)
        page.goto(base, wait_until="domcontentloaded", timeout=45000)
        d = page.get_by_role("dialog")
        def click(text):
            page.get_by_text(text,exact=True).first.click()
        def login(google):
            click("My Cases")
            if google:
                click("Continue with Google")
            else:
                d.locator('input').first.fill("9000000000")
                click("Send code")
                d.locator("[autocomplete=one-time-code]").fill("123456")
                click("Verify")
            d.locator('[name=name]').wait_for()
        def logout():
            d.get_by_text("Sign out",exact=True).click()
            d.wait_for(state="hidden")
        login(True)
        d.locator("[name=name]").fill("Test Resident")
        d.locator("select").first.select_option("Nanded")
        d.locator("[name=locality]").select_option("CIDCO")
        click("Save profile")
        d.get_by_role("checkbox").check()
        click("Request verification")
        d.get_by_text(re.compile("Pending review")).wait_for()
        assert d.evaluate("e=>e.scrollWidth<=e.clientWidth")
        logout()
        print("Google PKCE, onboarding and application passed")
        login(False)
        d.get_by_text(re.compile("Residence reviews")).click()
        d.locator("[name=decision]").select_option("verified")
        d.locator("[name=reason]").fill("Checked in person")
        click("Record decision")
        d.locator("[name=decision] option[value=revoked]").wait_for(state="attached")
        logout()
        print("OTP reviewer approval passed")
        login(True)
        d.get_by_text(re.compile("Verified resident")).wait_for()
        click("Continue signed in")
        click("Type report")
        page.locator("#citizen-complaint-text").fill("Leaking pipe near the public library")
        page.locator('button[type=submit]').filter(visible=True).first.click()
        click("Confirm & Finalize →")
        page.get_by_text("Saved to My Cases",exact=True).wait_for()
        click("My Cases")
        d.get_by_text(re.compile("^GRV-")).first.wait_for()
        d.locator("[name=view]").select_option("resolved")
        click("Refresh status")
        d.get_by_text("No matching cases.").wait_for()
        d.locator("[name=view]").select_option("active")
        click("Refresh status")
        d.locator("li").first.wait_for()
        with page.expect_download() as downloadable:
            click("Download acknowledgement")
        assert downloadable.value.suggested_filename.startswith("GRV-")
        click("Sign-in methods and devices")
        click("Sign out other devices")
        d.get_by_text(re.compile("Other sessions revoked")).wait_for()
        logout()
        page.get_by_text("Type report",exact=True).wait_for()
        assert not page.get_by_text(re.compile("^GRV-")).count()
        print("Automatic association and status history passed")
        page.reload()
        login(False)
        d.get_by_text("No saved cases.",exact=True).wait_for()
        logout()
        login(True)
        d.get_by_text(re.compile("^GRV-")).first.wait_for()
        d.locator("[name=locality]").select_option("Taroda")
        click("Save profile")
        d.get_by_text(re.compile("Not verified.*Taroda")).wait_for()
        logout()
        print("Account isolation, return login and move passed")
        for protected in (False, True):
            page.reload()
            login(True)
            click("Continue signed in")
            click("Type report")
            if not protected:
                page.locator(".pc-account-choice input").uncheck()
            page.locator("#citizen-complaint-text").fill(
                "Test report of domestic violence" if protected else "Damaged road outside the school")
            page.locator('button[type=submit]').filter(visible=True).first.click()
            click("Confirm & Finalize →")
            if protected:
                page.get_by_text("Receipt issued separately. Keep your private code.",exact=True).wait_for()
            click("My Cases" if protected else "Save to My Cases")
            d.locator("li").first.wait_for()
            assert d.locator("li").count() == 1, "unexpected saved-case count"
            logout()
        print("Opt-out and protected intake excluded from history")
        page.reload()
        login(True)
        click("Sign-in methods and devices")
        d.get_by_label("Link mobile (+91)").fill("9000000001")
        click("Send linking code")
        d.get_by_label("SMS code").fill("123456")
        click("Verify phone")
        d.get_by_text("Phone verified ✓").wait_for()
        click("Open offline draft")
        vault = page.locator("#citizen-draft")
        pin = vault.locator("input")
        complaint = page.locator("#citizen-complaint-text")
        complaint.fill("Private local test draft")
        ctx.set_offline(True)
        pin.fill("44445555")
        click("Save draft")
        vault.get_by_text("Encrypted draft saved on this device.").wait_for()
        complaint.fill("")
        page.on("dialog", lambda dialog: dialog.accept())
        pin.fill("44445555")
        click("Unlock")
        vault.get_by_text("Review your draft before sending.").wait_for()
        assert complaint.input_value() == "Private local test draft"
        pin.fill("44445555")
        click("Delete")
        vault.get_by_text("Deleted",exact=True).wait_for()
        ctx.set_offline(False)
        click("Sign out")
        page.get_by_text("Type report",exact=True).wait_for()
        login(False)
        click("Sign-in methods and devices")
        click("Link Google")
        d.get_by_text("Google ✓").wait_for()
        d.get_by_text("No saved cases.",exact=True).wait_for()
        logout()
        print("Phone and Google linking, offline save, unlock, delete and isolation passed")
        browser.close()
finally:
    for proc in (db,server):
        proc.terminate()
        proc.wait()

