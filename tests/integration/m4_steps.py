"""Mobile M4 rehearsal within the loopback M1–M3 test. Only synthetic identities."""
import re
import os
from datetime import datetime, timedelta, timezone
from playwright.sync_api import expect


def village_journey(page, login, logout, click, ctx, base):
    village = page.get_by_role("region", name="My Village", exact=True)
    nav=page.get_by_role("navigation",name="Citizen navigation")
    def show_board():
        nav.get_by_role("button",name="My Village").click()
    def button(title):
        return village.get_by_role("button", name=title, exact=True)
    def press(title):
        button(title).click()
    def item(title):
        return village.locator("article").filter(has_text=title).first
    def choose():
        show_board()
        village.get_by_label("Browse locality").select_option("Nanded|CIDCO")
        village.get_by_text("This month · public issues", exact=True).wait_for()
    def enter(google):
        login(google)
        click("\u2190 Home")
        if google:
            show_board()
            expect(village.get_by_label("Browse locality")).to_have_value("Nanded|CIDCO")
        else:
            choose()
    def leave():
        page.get_by_text("Sign out",exact=True).first.click()
        expect(page.get_by_text("Sign out",exact=True)).to_have_count(0)
    def create(kind,title,message):
        press("Create")
        if kind!="community":
            village.locator("select").filter(has=page.locator('option[value="community"]')).select_option(kind)
        village.locator("input[name=title]").fill(title)
        village.locator("textarea[name=body]").fill(message)
    def publish(title):
        press("Preview")
        press("Save draft")
        row=item(title)
        row.get_by_role("button",name="Publish reviewed draft").click()
        expect(village.get_by_role("button",name="Latest",exact=True)).to_have_attribute("aria-pressed","true")
        item(title).wait_for()

    enter(False)
    create("notice","Water service","Pipe inspection")
    event = datetime.now(timezone(timedelta(hours=5,minutes=30)))+timedelta(minutes=35)
    village.locator("input[name=event]").fill(event.strftime("%Y-%m-%dT%H:%M"))
    village.get_by_text("Reviewed translations",exact=True).click()
    village.locator("textarea[name=mr]").fill("जलवाहिनी तपासणी")
    publish("Water service")
    create("poll","Garden hours","Choose opening time")
    village.locator("textarea[name=options]").fill("Morning\nEvening")
    publish("Garden hours")
    create("meeting","Gram Sabha","Road safety")
    village.locator("input[name=event]").fill(event.strftime("%Y-%m-%dT%H:%M"))
    village.locator("input[name=venue]").fill("Village hall")
    publish("Gram Sabha")
    create("project","Park repairs","Footpath replacement")
    village.locator("input[name=department]").fill("Public works")
    village.locator("input[name=milestone]").fill("Phase one")
    village.locator("input[name=source]").fill("https://example.invalid/record")
    publish("Park repairs")
    expect(item("Park repairs")).to_contain_text("Budget · Unavailable")
    m5=os.environ.get("NEXT_PUBLIC_M5_INTELLIGENCE")=="true"
    if m5:
        village.get_by_text("Ask Nivaran",exact=True).click()
        panel=village.get_by_role("region",name="Civic assistant")
        panel.get_by_text("Weekly brief and trends",exact=True).click()
        expect(panel).to_contain_text("Overdue among active issues")
        live=os.environ.get("M5_LIVE_TEST")=="true"
        def generation(button,scope,script):
            with page.expect_response(lambda res: res.url.endswith("/api/v1/intelligence")
                                      and '"ai":true' in (res.request.post_data or ""),timeout=35000) as response:
                panel.get_by_role("button",name=button,exact=True).click()
            payload=response.value.json()
            generated=payload.get("ai")
            assert generated and generated["model"].startswith("gemini-"), "Gemini unavailable or output rejected"
            text=generated["text"]
            assert re.search(script,text) and scope in text and not re.search(r"GRV-|https?://",text)
            expect(panel.locator("[data-gemini]").filter(has_text=text)).to_be_visible(timeout=10000)
            print("M5 live",generated["model"],text)
        if live:
            generation("Summarise with Gemini","[T]",r"[A-Za-z]")
        panel.get_by_label("Answer language").select_option("hi")
        panel.locator("textarea").fill("पानी कब आएगा?")
        if live:
            generation("Gemini से पूछें","[S1]",r"[\u0900-\u097f]")
        else:
            panel.get_by_role("button",name="पूछें",exact=True).click()
        expect(panel).to_contain_text("Pipe inspection")
        expect(panel).to_contain_text("Nanded pilot office")
        page.evaluate("""() => { window.speechSynthesis.speak = u => window.testVoice = [u.lang, u.text] }""")
        panel.get_by_role("button",name="सुनें",exact=True).click()
        language,spoken=page.evaluate("window.testVoice")
        assert language=="hi-IN" and "Nanded pilot office" in spoken
        panel.get_by_role("button",name="प्रविष्टि देखें",exact=True).click()
        expect(item("Water service")).to_be_focused()
        panel.get_by_label("Answer language").select_option("mr")
        panel.locator("textarea").fill("पाणी कधी येईल?")
        ctx.set_offline(True)
        try:
            panel.get_by_role("button",name="विचारा",exact=True).click()
            panel.get_by_role("alert").wait_for()
        finally:
            ctx.set_offline(False)
        expect(panel.locator("textarea")).to_have_value("पाणी कधी येईल?")
        if live:
            generation("Gemini ला विचारा","[S1]",r"[\u0900-\u097f]")
        else:
            panel.get_by_role("button",name="विचारा",exact=True).click()
        expect(panel).to_contain_text("जलवाहिनी तपासणी")
        panel.get_by_label("Answer language").select_option("en")
        panel.get_by_text("Verified project · Water main renewal").click()
        panel.get_by_role("button",name="Import as draft").click()
        expect(item("Water main renewal")).to_contain_text("Survey complete")
        item("Water main renewal").get_by_role("button",name="Publish reviewed draft").click()
        expect(button("Latest")).to_have_attribute("aria-pressed","true")
        print("M5 multilingual sources, summary, offline retry and verified import passed")
    create("scheme","Community garden grants","Eligible groups can apply at the office")
    publish("Community garden grants")
    press("Schemes")
    item("Community garden grants").wait_for()
    press("Submissions and review")
    scheme=item("Community garden grants")
    scheme.get_by_text("Withdraw", exact=True).click()
    scheme.get_by_label("Reason for withdrawal").fill("Application period postponed")
    scheme.get_by_role("button",name="Confirm withdrawal").click()
    expect(item("Community garden grants")).to_contain_text("Cancelled")
    press("Schemes")
    village.get_by_text("No entries here yet.",exact=True).wait_for()
    assert village.evaluate("el=>el.scrollWidth<=el.clientWidth")
    leave()

    enter(True)
    notice=item("Water service")
    if m5:
        page.evaluate("""() => {
          window.testAlerts=[];
          window.Notification=class {
            static permission='default';
            static async requestPermission(){return this.permission='granted'}
            constructor(title, opts){window.testAlerts.push([title,opts.body])}
          }
        }""")
        village.get_by_text("Ask Nivaran",exact=True).click()
        panel.locator("textarea").fill("Water service")
        press("Refresh")
        village.get_by_text("This month · public issues",exact=True).wait_for()
        expect(panel.locator("textarea")).to_have_value("Water service")
        panel.get_by_text("Local alerts · CIDCO").click()
        panel.get_by_label("Nearby issues and notices").check()
        panel.get_by_label("Weekly brief",exact=True).check()
        if os.environ.get("NEXT_PUBLIC_M5_BROWSER_ALERTS")=="true":
            panel.get_by_label("Browser alerts while the app is open").check()
        panel.get_by_role("button",name="Save alerts").click()
        panel.get_by_text("Alert settings saved").wait_for()
        if os.environ.get("NEXT_PUBLIC_M5_BROWSER_ALERTS")=="true":
            page.wait_for_function("window.testAlerts.length===1")
            assert page.evaluate("window.testAlerts[0][0]==='NivaranOS' && !window.testAlerts[0][1].includes('Water')")
        assert village.evaluate("el=>el.scrollWidth<=el.clientWidth")
        village.get_by_text("Ask Nivaran",exact=True).click()
    notice.get_by_role("button",name="मराठी",exact=True).click()
    expect(notice).to_contain_text("जलवाहिनी तपासणी")
    notice.get_by_role("button",name="Remind one hour before").click()
    notice.get_by_role("button",name="Reminder on").wait_for()
    press("Advisory polls")
    village.get_by_label("Morning",exact=True).check()
    press("Cast vote")
    village.get_by_text("Vote recorded",exact=True).wait_for()
    expect(button("Cast vote")).to_have_count(0)
    create("community","Clean river","Join us on Saturday")
    press("Preview")
    press("Submit for review")
    expect(item("Clean river")).to_contain_text("Awaiting review")
    assert village.evaluate("el=>el.scrollWidth<=el.clientWidth")
    leave()

    def review(decision):
        enter(False)
        press("Submissions and review")
        row=item("Clean river")
        row.locator("select[name=decision]").select_option(decision)
        row.locator("input[name=reason]").fill("Add date" if decision=="returned" else "Date checked")
        row.get_by_role("checkbox").check()
        row.get_by_role("button",name="Record decision").click()
        village.get_by_role("status").filter(has_text="Saved").wait_for()
        expect(item("Clean river")).to_have_count(0)
    review("returned")
    item("Water service").get_by_role("button",name="Edit",exact=True).click()
    village.locator("textarea[name=body]").fill("Inspection delayed")
    village.locator("input[name=reason]").fill("New work schedule")
    press("Preview")
    press("Publish checked correction")
    expect(item("Water service")).to_contain_text("New work schedule")
    leave()
    enter(True)
    page.get_by_role("button",name="Inbox",exact=True).first.click()
    page.get_by_role("region",name="Community issues").get_by_text("New work schedule",exact=True).wait_for()
    if m5:
        alerts=page.get_by_role("region",name="Community issues").get_by_role("button",name="Mark alert read",exact=True)
        alerts.first.wait_for()
        count=alerts.count()
        alerts.first.click()
        expect(alerts).to_have_count(count-1)
        print("M5 local subscriptions and inbox read state passed")
    show_board()
    press("My submissions")
    expect(item("Clean river")).to_contain_text("Add date")
    item("Clean river").get_by_role("button",name="Edit",exact=True).click()
    village.locator("textarea[name=body]").fill("Join us on 22 April")
    press("Preview")
    press("Submit for review")
    expect(item("Clean river")).to_contain_text("Awaiting review")
    leave()
    review("published")
    leave()

    click("Explore your locality")
    choose()
    press("Community")
    expect(item("Clean river")).to_contain_text("Resident post")
    expect(item("Clean river")).to_contain_text("22 April")
    press("Advisory polls")
    expect(item("Garden hours")).to_contain_text("Verified local residence required")
    expect(button("Cast vote")).to_have_count(0)
    village.get_by_label("Browse locality").select_option("Nanded|Taroda")
    village.get_by_text("No entries here yet.",exact=True).wait_for()
    expect(item("Garden hours")).to_have_count(0)
    guest=ctx.request.post(base+"/api/v1/village",data={"op":"board","taluka":"Nanded","locality":"CIDCO"})
    assert guest.status==200 and guest.json()["work"]==[] and "no-store" in guest.headers["cache-control"]
    assert all(row["kind"]!="scheme" for row in guest.json()["items"])
    village.get_by_label("Browse locality").select_option("Nanded|CIDCO")
    press("Projects")
    item("Park repairs").get_by_role("button",name="Report a related issue").click()
    expect(page.locator("#citizen-complaint-text")).to_have_value(re.compile("Project .*Park repairs"))
    page.reload(wait_until="networkidle")
    print("M4 publishing, schemes, cancellation, meetings, project intake, translations, reminders, corrections, verified voting, moderation and guest isolation passed")
