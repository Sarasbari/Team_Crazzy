"""Run after the isolated build in docs/m1-pilot.md. Requires Python Playwright and Chrome."""
import os
import re
import subprocess
from playwright.sync_api import expect, sync_playwright

base = "http://127.0.0.1:38913"
test_width=int(os.environ.get("NIVARAN_WIDTH","390"))
fixture = "http://127.0.0.1:38912"
env = dict(os.environ, NIVARAN_QA_BUILD=os.environ.get("NIVARAN_QA_BUILD","true"), RESOLUTION_ENABLED="false",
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
        ctx = browser.new_context(viewport={"width":test_width, "height":844})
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
        # Wait for the initial client-side requests before interacting with the server-rendered button.
        page.goto(base, wait_until="networkidle", timeout=45000)
        d = page.locator(".pc-book")
        nav=page.get_by_role("navigation",name="Citizen navigation")
        home=page.get_by_role("region",name="Citizen home")
        def destination(name):
            nav.get_by_role("button",name=name,exact=True).click()
        def click(text):
            if text=="Type report":
                destination("Report")
            if text=="My Cases":
                page.get_by_role("button",name=text,exact=True).first.click()
                return
            page.get_by_text(text,exact=True).filter(visible=True).first.click()
        def login(google):
            if nav.is_visible():
                click("Sign in")
            elif not d.is_visible():
                click("My Cases")
            entry=d
            if google:
                entry.get_by_role("button",name="Continue with Google").click()
            else:
                if env.get("PAPER_PREVIEW")=="true":
                    page.screenshot(path=".next/signin.png")
                entry.locator('input').first.fill("9000000000")
                click("Send code")
                entry.locator("[autocomplete=one-time-code]").fill("123456")
                click("Verify")
            d.locator("[name=view]").wait_for()
            manage()
        def manage():
            summary=d.get_by_text("Link a receipt or manage account",exact=True)
            if not summary.evaluate("e=>e.parentElement.open"):
                summary.click()
            d.locator('[name=name]').wait_for()
        def logout():
            d.get_by_text("Sign out",exact=True).click()
            d.wait_for(state="hidden")
        if env.get("NEXT_PUBLIC_M4_VILLAGE")=="true":
            if env.get("PAPER_PREVIEW")=="true":
                page.set_viewport_size({"width":1280,"height":900})
                page.screenshot(path=".next/welcome.png")
                page.set_viewport_size({"width":test_width,"height":844})
            for lang in ("हिंदी","मराठी","EN"):
                page.get_by_role("button",name=lang,exact=True).click()
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),lang
            click("Explore your locality")
            expect(home.get_by_role("heading",name="Village news")).to_be_visible()
            expect(home.get_by_role("heading",name="Nearby issues")).to_be_visible()
            for width in (390,1280,320):
                page.set_viewport_size({"width":width,"height":850})
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                if env.get("PAPER_PREVIEW")=="true":
                    page.screenshot(path=f".next/guest-{width}.png",full_page=True)
            page.set_viewport_size({"width":test_width,"height":844})
        login(True)
        d.locator("[name=name]").fill("Test Resident")
        d.locator('form:has(input[name=name]) select:not([name])').select_option("Nanded")
        d.locator("[name=locality]").select_option("CIDCO")
        click("Save profile")
        d.locator("form").filter(has_text="Request verification").get_by_role("checkbox").check()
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
        if env.get("NEXT_PUBLIC_M4_VILLAGE") == "true":
            from m4_steps import village_journey
            village_journey(page,login,logout,click,ctx,base)
        login(True)
        d.get_by_text(re.compile("Verified resident")).wait_for()
        click("\u2190 Home")
        if env.get("NEXT_PUBLIC_M4_VILLAGE")=="true":
            expect(home.get_by_role("heading",name=re.compile("^Namaste,"))).to_be_visible()
            expect(home.get_by_label("Home news locality")).to_have_value("Nanded|CIDCO")
            if env.get("PAPER_PREVIEW")=="true":
                page.evaluate("window.scrollTo(0,0)")
                page.screenshot(path=".next/resident.png")
                page.set_viewport_size({"width":1280,"height":1100})
                page.screenshot(path=".next/home-news.png",full_page=True)
                page.set_viewport_size({"width":test_width,"height":844})
            home.get_by_role("button").filter(has_text="Water service").first.click()
            expect(page.locator("article").filter(has_text="Water service").first).to_be_focused()
            destination("Home")
            if env.get("NEXT_PUBLIC_M5_INTELLIGENCE")=="true":
                home.get_by_text("Ask Nivaran & weekly brief",exact=True).click()
                expect(page.get_by_role("region",name="Civic assistant")).to_be_visible()
                destination("Home")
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
        manage()
        click("Sign-in methods and devices")
        click("Sign out other devices")
        d.get_by_text(re.compile("Other sessions revoked")).wait_for()
        logout()
        page.get_by_text("Explore your locality",exact=True).wait_for()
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
        if env.get("NEXT_PUBLIC_M2_PREVIEW") == "true":
            login(True)
            receipt = re.search(r"GRV-\d+", d.locator("li").first.inner_text()).group()
            if env.get("NEXT_PUBLIC_M5_INTELLIGENCE")=="true":
                endpoint=base+"/api/v1/intelligence"
                query=dict(op="ask",lang="en",taluka="Nanded",locality="CIDCO",question="my case "+receipt)
                assert ctx.request.post(endpoint,data=query).status==401
                def ask_as(identity):
                    return ctx.request.post(endpoint,data=query,headers={"Authorization":"Bearer "+identity})
                assert ask_as("22222222-2222-4222-8222-222222222222").status==404
                case=ask_as("11111111-1111-4111-8111-111111111111")
                assert case.ok and case.json()["refs"][0]["type"]=="receipt" and receipt not in case.text()
                print("M5 private status, guest denial and account isolation passed")
            click("Community sharing")
            d.get_by_label("Saved receipt ID").fill(receipt)
            click("Preview sharing")
            d.get_by_text("Pipeline leak",exact=True).wait_for()
            d.locator("select[name=audience]").select_option("public")
            d.get_by_label("I agree to share",exact=False).check()
            click("Request sharing")
            d.get_by_text(re.compile("Awaiting review")).wait_for()
            logout()
            login(False)
            click("Community sharing")
            click("Staff review")
            click("Load assigned previews")
            d.get_by_label("I checked privacy",exact=False).check()
            click("Approve release")
            d.get_by_text("Released",exact=True).wait_for()
            logout()
            login(True)
            click("Community sharing")
            d.get_by_label("Saved receipt ID").fill(receipt)
            click("Preview sharing")
            key = d.locator("code").last.inner_text()
            url = base + "/api/v1/issues?id=" + key
            public = ctx.request.get(url)
            assert public.status == 200 and public.json()["id"] == key and receipt not in public.text()
            if env.get("NEXT_PUBLIC_M5_INTELLIGENCE")=="true":
                query.update(question="पानी कब आएगा?",lang="hi")
                sources=ctx.request.post(endpoint,data=query).json()["refs"]
                assert any(r["type"]=="issue" and r["id"]==key for r in sources)
                assert any(r["type"]=="notice" and r["correction"]=="New work schedule" for r in sources)
                print("M5 corrected notice with current public issue passed")
            assert "no-store" in public.headers["cache-control"]
            click("\u2190 Home")
            community = page.get_by_role("region",name="Community issues")
            if env.get("NEXT_PUBLIC_M4_VILLAGE")=="true":
                expect(home.get_by_text(receipt,exact=True)).to_be_visible()
                expect(home.get_by_label("Home news locality")).to_have_value("Nanded|Taroda")
                home.get_by_label("Home news locality").select_option("Nanded|CIDCO")
                if env.get("PAPER_PREVIEW")=="true":
                    home.get_by_text("Pipeline leak",exact=True).first.wait_for()
                    page.set_viewport_size({"width":1280,"height":1280})
                    page.evaluate("window.scrollTo(0,0)")
                    page.screenshot(path=".next/personalised.png",full_page=True)
                    page.set_viewport_size({"width":test_width,"height":844})
                home.get_by_role("button").filter(has_text="Pipeline leak").first.click()
                community.get_by_text("Official timeline").wait_for()
                print("Personalised case history, locality switch and Home issue link passed")
            def press(label):
                if label=="Home" and not community.is_visible():
                    destination("Nearby")
                community.get_by_role("button",name=label,exact=True).first.click()
            press("Home")
            card = community.locator('[data-issue="'+key+'"]')
            card.wait_for()
            press("Nearby")
            ctx.clear_permissions()
            ctx.grant_permissions([])
            press("Use current location")
            community.get_by_text("Location unavailable or stale. Choose a locality.").wait_for()
            ctx.clear_permissions()
            ctx.grant_permissions(["geolocation"])
            ctx.set_geolocation({"latitude":19.121,"longitude":77.30,"accuracy":10})
            press("Use current location")
            community.get_by_label("Radius").select_option("500")
            card.wait_for()
            assert "111 m" in card.inner_text()
            press("Map")
            card.wait_for()
            assert community.locator("[data-issue]").count()==1
            press("List")
            community.get_by_role("combobox",name="Locality").select_option("Taroda")
            community.get_by_text("No matching public updates.").wait_for()
            community.get_by_role("combobox",name="Locality").select_option("CIDCO")
            card.wait_for()
            community.get_by_text("Search and filters").click()
            community.get_by_role("combobox",name="Category").select_option("C001")
            community.get_by_text("No matching public updates.").wait_for()
            community.get_by_role("combobox",name="Category").select_option("C003")
            card.wait_for()
            press("Follow locality")
            community.get_by_text("Inbox updates",exact=True).first.wait_for()
            press("View timeline")
            community.get_by_text("Official timeline").wait_for()
            collective = env.get("NEXT_PUBLIC_M3_COLLECTIVE") == "true"
            if collective:
                press("I am affected")
                community.get_by_role("button",name="Retract · Affected").wait_for()
                press("I observed this")
                community.get_by_role("button",name="Retract · Observed").wait_for()
                community.get_by_text("Add an update or report a concern").click()
                community.get_by_label("Public text after approval").fill("Water near the bus stop")
                press("Send for review")
                community.get_by_text("Submitted. Check Inbox for review decisions.").wait_for()
                public_read = {"op":"read","issue":key}
                assert not ctx.request.post(base+"/api/v1/collective",data=public_read).json()["posts"]
                assert community.evaluate("el=>el.scrollWidth<=el.clientWidth")
            press("Follow issue")
            community.get_by_role("button",name="Unfollow",exact=True).nth(1).wait_for()
            press("Following")
            card.wait_for()
            assert ctx.request.post(fixture+"/fixture/progress",data={"receipt":receipt}).ok
            community.get_by_role("button",name=re.compile("^Inbox")).click()
            press("View timeline")
            community.locator("ol").get_by_text(re.compile("Resolved")).wait_for()
            if collective:
                press("Still unresolved")
                community.get_by_text("Still unresolved",exact=True).first.wait_for()
                expect(community.get_by_role("button",name="Still unresolved")).to_have_count(0)
            community.get_by_role("navigation").get_by_role("button",name=re.compile("^Inbox")).click()
            press("Mark read")
            community.get_by_text("Followed updates",exact=True).click()
            quiet = community.get_by_label("Quiet hours",exact=False)
            quiet.click()
            expect(quiet).to_be_checked(timeout=15000)
            quiet.click()
            expect(quiet).not_to_be_checked(timeout=15000)
            press("Resolved")
            card.wait_for()
            assert community.evaluate("el=>el.scrollWidth<=el.clientWidth")
            logout_button = page.get_by_text("Sign out",exact=True).first
            logout_button.click()
            click("Explore your locality")
            press("Home")
            card.wait_for()
            press("View timeline")
            community.get_by_text("Official timeline").wait_for()
            assert not community.get_by_role("button",name="Follow issue").count()
            if collective:
                assert not community.get_by_role("button",name="I am affected").count()
                login(False)
                click("\u2190 Home")
                destination("Nearby")
                community.get_by_role("button",name=re.compile("^Inbox")).click()
                press("Review worklist")
                def review(kind,decision):
                    form=community.locator("form").filter(has_text=kind).first
                    form.locator('[name=decision]').select_option(decision)
                    form.locator('[name=reason]').select_option("checked")
                    form.locator('[name=screened]').check()
                    with page.expect_response(lambda r: r.url.endswith("/collective") and r.request.post_data_json.get("op")=="review") as decision_response:
                        form.get_by_role("button",name="Record review").click()
                    assert decision_response.value.status == 200
                review("Repair feedback","partial")
                expect(community.locator("form").filter(has_text="Repair feedback")).to_have_count(0)
                review("Water near the bus stop","approve")
                expect(community.locator("form").filter(has_text="Water near the bus stop").locator("strong")).to_contain_text("Reviewed")
                page.get_by_text("Sign out",exact=True).first.click()
                click("Explore your locality")
                press("Home")
                card.wait_for()
                press("View timeline")
                community.get_by_text("Water near the bus stop",exact=True).wait_for()
                print("M3 affected, observation, moderated comment, guest view and contested repair passed")
            login(True)
            click("Community sharing")
            d.get_by_label("Saved receipt ID").fill(receipt)
            click("Preview sharing")
            click("Withdraw sharing")
            d.get_by_text("Withdrawn",exact=True).wait_for()
            assert ctx.request.get(url).status == 404
            if collective:
                assert ctx.request.post(base+"/api/v1/collective",data=public_read).status == 404
            unavailable = ctx.request.post(base+"/api/v1/discovery",data={"op":"detail","id":key})
            assert unavailable.status == 404 and "no-store" in unavailable.headers["cache-control"]
            click("\u2190 Home")
            press("Home")
            community.get_by_text("No matching public updates.").wait_for()
            community.get_by_role("button",name=re.compile("^Inbox")).click()
            community.get_by_text(re.compile("^GRV-")).first.wait_for()
            assert not community.get_by_role("button",name="View timeline").count()
            print("Home, GPS and manual Nearby, map/list, filters, subscriptions, timeline, inbox and withdrawal passed")
            click("My Cases")
            logout()
            print("Owner preview, independent release, guest access and withdrawal passed")
        for protected in (False, True):
            page.reload()
            login(True)
            click("\u2190 Home")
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
        manage()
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
        page.get_by_text("Explore your locality",exact=True).wait_for()
        login(False)
        manage()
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

