"""Isolated browser flow. Run with --main for regular authentication or without it for training."""
import subprocess, os, re, io
from playwright.sync_api import sync_playwright
from PIL import Image
os.environ.update(NIVARAN_QA_BUILD=os.environ.get('NIVARAN_QA_BUILD','true'), RESOLUTION_TEST='1', RESOLUTION_PORT='3498')
import json, secrets, uuid, sys
main = '--main' in sys.argv
width=int(os.environ.get("NIVARAN_WIDTH", "1280"))
viewport=dict(width=width,height=844 if width<700 else 900)
accounts = {name: dict(member=str(uuid.uuid4()), credential=secrets.token_hex(32)) for name in ['Mira', 'Crew D002', 'Lead D002', 'Dev']}
import urllib.request, threading
external=main and os.environ.get("NIVARAN_ROLLBACK_BROWSER")=="1"
origin='http://127.0.0.1:3479' if external else 'http://127.0.0.1:3498'
fixture_live=main and os.environ.get("NIVARAN_LIVE_FIXTURE")=="1" and not external
if fixture_live:
    origin="http://127.0.0.1:3200"
    os.environ["RESOLUTION_PORT"]="3200"
proc=None
if external:
    accounts=json.load(sys.stdin)
else:
    if main:
        os.environ['NIVARAN_BROWSER_FIXTURE'] = json.dumps(accounts)
    proc = subprocess.Popen(['node', '--import', 'tsx', 'scripts/rehearse-resolution.ts'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
try:
    if proc:
        for line in proc.stdout:
            if 'Presenter sign-in code' in line:
                code = line.strip().split()[-1]
                break
        else:
            raise RuntimeError('demo did not launch')
        for line in proc.stdout:
            if 'Ready' in line:
                break
        else:
            raise RuntimeError('server stopped')
        threading.Thread(target=lambda: [print('server error') for line in proc.stdout if 'Error' in line], daemon=True).start()
    print('ready', urllib.request.build_opener(urllib.request.ProxyHandler({})).open(origin+'/resolution', timeout=60).status)
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chrome', headless=True, args=['--no-proxy-server'])
        c = b.new_context(viewport=viewport,permissions=['geolocation'], geolocation=dict(latitude=19.123456789, longitude=77.123456789, accuracy=6.375))
        page = c.new_page()
        page.set_default_timeout(60000)
        page.on('pageerror', lambda e: print(str(e)[:80]))
        page.on('response', lambda r: print('status', r.status,r.url.split('?')[0]) if r.status >= 400 else None)
        page.goto(origin+'/resolution', wait_until='domcontentloaded', timeout=60000)
        loc = page.locator
        click = lambda x: page.get_by_role('button', name=x, exact=True).click()
        endpoint = origin+'/api/v1/resolution'
        login = {'op': 'login', 'member': '12345678-1234-4123-8123-123456789012'}
        assert c.request.post(endpoint, data=login).status == 401
        assert c.request.post(endpoint, data={**login, 'credential': '00000000'}).status == 401
        print('unauthorized rejected')

        def staff_login(name):
            for k, v in accounts[name].items():
                loc('[name=' + k + ']').fill(v)
            click('Sign in')
            loc('.rv-brief').wait_for()
        if main:
            staff_login('Mira')
            page.goto(origin+'/')
            click('Type report')
            if fixture_live:
                click('Continue with Google')
                loc('input[name=name]').fill('Sample')
                loc('input[name=surname]').fill('Resident')
                loc('input[name=phone]').fill('9000000000')
                loc('textarea[name=address]').fill('Private home')
                loc('.pc-profile select').select_option(label='Nanded')
                loc('[name=locality]').fill('Missing Village')
                portrait=io.BytesIO()
                Image.new("RGB",(100,120),"teal").save(portrait,format="PNG")
                loc('.pc-portrait input[type=file]').set_input_files(dict(name="avatar.png",mimeType="image/png",buffer=portrait.getvalue()))
                loc('.pc-portrait img').wait_for()
                click('Save profile')
                print("signed in with isolated citizen and profile")
            loc('[name=report-category]').select_option('C003')
            loc('#citizen-complaint-text').fill('Water leak beside the old fountain')
        else:
            loc('[name=credential]').fill(code)
            click('Sign in')
            loc('.rv-personas').wait_for()
            print('signed in')
            page.goto(origin+'/')
            loc('.pc-film video').wait_for()
            click('Track ID')
            loc('[name=token]').wait_for()
            click('Home')
            click('Type report')
            page.get_by_label('Training category').select_option('C003')
            loc('textarea[name=description]').fill('Water leak beside the old fountain')
        page.route('https://tile.openstreetmap.org/**', lambda route: route.abort())
        click('Load street map')
        page.get_by_text('Street map unavailable', exact=False).wait_for()
        loc('.rv-map').click(position=dict(x=56, y=89))
        page.get_by_text('Manual pin', exact=True).wait_for()
        click('Hide map')
        click('Use my location at the site')
        page.get_by_text('Device GPS', exact=True).wait_for()
        stream = io.BytesIO()
        Image.new('RGB', (50, 50), 'navy').save(stream, format='PNG')
        if fixture_live:
            loc('.pc-media input[type=file]').set_input_files(dict(name="proof.png",mimeType="image/png",buffer=stream.getvalue()))
            loc('.pc-media input[type=checkbox]').check()
        loc('[name=site-photo]').set_input_files(dict(name='demo.png', mimeType='image/png', buffer=stream.getvalue()))
        loc('img[alt="Selected incident"]').wait_for()
        loc('[name=landmark]').fill('East gate, garden road')
        page.on('dialog', lambda d: d.accept())

        def offline(check):
            c.set_offline(True)
            loc('.rv-vault summary').click()

            def vault(action, expect, pin='87923451'):
                loc('.rv-vault input').fill(pin)
                click(action)
                page.get_by_text(expect, exact=False).first.wait_for()
            vault('Save draft', 'Encrypted draft saved')
            if check:
                loc('[name=landmark]').fill('changed')
            vault('Unlock', 'Check the PIN', '12345678')
            vault('Unlock', 'Review your draft')
            if check:
                assert loc('[name=landmark]').input_value() == 'East gate, garden road'
            vault('Delete', 'Deleted')
            c.set_offline(False)
            print('offline pass')
        offline(True)
        loc('[name=site-consent]').check()
        if main:
            click('Save & Check Details →')
            click('Confirm & Finalize →')
        else:
            click('Save report')
        page.get_by_text('Site evidence attached').wait_for()
        citizen = page
        report = re.search('GRV-[0-9]+', citizen.inner_text('body')).group()
        page = c.new_page()
        page.set_default_timeout(30000)
        page.on('dialog', lambda d: d.accept())
        page.on('response', lambda r: print('staff status', r.status) if r.status >= 400 else None)
        page.goto(origin+'/resolution')
        loc = page.locator

        def check_desk(role_name):
            loc(f'.sd-scene[data-scene="{role_name}"]').wait_for()
            if main and role_name!="admin":
                for language,title in [('हिन्दी','पाइपलाइन में रिसाव'),('मराठी','जलवाहिनीची गळती'),('English','Pipeline leakage')]:
                    click(language)
                    loc('.rv-result').filter(has_text=report).filter(has_text=title).first.wait_for()
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(role_name,language)
                page.wait_for_load_state("networkidle")
            page.set_viewport_size(dict(width=1440, height=960))
            page.evaluate('window.scrollTo(0,0)')
            loc('.sd-replay').click()
            assert loc('.sd-sun').evaluate('el => getComputedStyle(el).animationName') == 'sd-rise'
            loc('.sd-art').evaluate('el => Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished))')
            for width in (1440, 390):
                page.set_viewport_size(dict(width=width, height=960 if width == 1440 else 844))
                page.evaluate('window.scrollTo(0,0)')
                folder = os.environ.get('NIVARAN_SCREENSHOTS')
                if folder:
                    mode = 'main' if main else 'demo'
                    page.screenshot(path=f'{folder}/{mode}-{role_name}-{width}.png')
                assert page.evaluate('document.documentElement.scrollWidth') == width, (role_name, width)
            page.emulate_media(reduced_motion='reduce')
            assert loc('.sd-replay').is_hidden()
            assert loc('.sd-sun').evaluate('el => getComputedStyle(el).animationName') == 'none'
            page.emulate_media(reduced_motion='no-preference')
            page.set_viewport_size(viewport)
            if os.environ.get("NIVARAN_ALL_PAGES")=="true":
                options=loc(".js-sheet [data-page]")
                assert options.count()==17
                for i in range(1,17):
                    target=options.nth(i).get_attribute("data-page")
                    click('All pages')
                    options.nth(i).click()
                    if target=='today':
                        loc('.sd-scene').wait_for()
                        continue
                    loc('.js-connected[data-screen="'+target+'"]').wait_for()
                    page.wait_for_load_state("networkidle")
                    alerts = loc('.js-connected [role=alert]').all_inner_texts()
                    assert set(alerts) <= {'Escalated for attention', 'Shared proof disputed. Check the site again.'}, (target, alerts)
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(role_name,target,viewport)
                click('All pages')
                options.first.click()
                loc('.sd-scene').wait_for()
                page.wait_for_load_state("networkidle")
                if role_name!='admin':
                    select()
                print(role_name, viewport, '17 pages')


        def select():
            loc('.rv-result').filter(has_text=report).click()
            loc('.rv-detail').filter(has_text=report).wait_for()
        select()
        if fixture_live:
            assert 'Sample Resident' in loc('.rv-detail').inner_text()
            assert 'Private home' not in loc('.rv-detail').inner_text()
            loc('.rv-detail .pc-portrait img').wait_for()
        check_desk('officer')
        click('View citizen evidence')
        if fixture_live: loc('.rv-site img[alt=Evidence]').wait_for()
        link = loc('.rv-pin a').first
        link.wait_for()
        assert link.get_attribute('href').endswith('19.123456789,77.123456789')
        assert '6.375 m' in loc('.rv-pin').inner_text()
        assert 'East gate, garden road' in loc('.rv-site').inner_text()
        print('evidence pass')

        def role(name, choose=True):
            if main:
                click('Sign out')
                staff_login(name)
            else:
                loc('.rv-personas button').filter(has_text=name).click()
            if not main:
                loc('.rv-personas button[aria-pressed=true]').filter(has_text=name).wait_for()
            if choose:
                select()
            print(name, 'ok')

        def action(a, kind=None):
            print(a)
            loc('[data-action=' + a + ']').click()
            if a == 'START':
                return
            if a == 'ALLOCATE':
                loc('button').filter(has_text='least loaded').click()
            if a == 'PHOTO':
                loc('.rv-confirm select').select_option(kind)
                loc('.rv-confirm input[type=file]').set_input_files(dict(name='work.png', mimeType='image/png', buffer=stream.getvalue()))
                loc('[alt="Review evidence"]').wait_for()
                if kind == 'before':
                    offline(False)
            if loc('textarea[name=note]').count():
                loc('textarea[name=note]').fill('Pipe repair checked on site.')
            click('Confirm')
            loc('form.rv-confirm').wait_for(state='detached')
            loc('.rv-detail').filter(has_text=report).wait_for()
        action('ASSIGN')
        role('Lead D002')
        check_desk('department')
        action('ACCEPT')
        action('ALLOCATE')
        role('Crew D002')
        check_desk('worker')
        page.set_viewport_size(viewport)
        assert page.evaluate('document.documentElement.scrollWidth') == viewport["width"]
        action('START')
        action('PHOTO', 'before')
        action('PHOTO', 'after')
        action('SUBMIT')
        citizen.get_by_role('button',name='View progress').click()
        citizen.locator('.pj-hero h1').filter(has_text='Quality review').wait_for()
        assert citizen.locator('.pj-path [aria-current=step]').inner_text()=='Review'
        stages = citizen.locator('.rv-time li span').all_text_contents()
        assert stages[0] == 'Quality review' and stages.count('In progress') == 1
        citizen.set_viewport_size(dict(width=390,height=844))
        assert citizen.evaluate('document.documentElement.scrollWidth')==390
        citizen.set_viewport_size(viewport)
        page.set_viewport_size(viewport)
        role('Lead D002')
        action('QUALITY_OK')
        role('Mira')
        for kind in ['before', 'after']:
            loc('.rv-detail button').filter(has_text=re.compile('^' + kind + ' ·')).click()
            loc('.rv-detail input[type=checkbox]').check()
            loc('.rv-detail button').filter(has_text='× Close').click()
        action('VERIFY')
        citizen.get_by_role('button', name='View progress').click()
        citizen.get_by_role('button', name='Review repair photos').click()
        citizen.locator('.rv-compare img').nth(1).wait_for()
        print('comparison ok')
        for a in ['READ', 'CONFIRM', 'APPEAL']:
            if a == 'APPEAL':
                citizen.locator('.rv-card textarea').fill('The pipe leaks again. Please inspect.')
            citizen.locator('[data-action=' + a + ']').click()
            citizen.locator('.rv-confirm .rv-primary').click()
            citizen.locator('.rv-confirm').wait_for(state='detached')
            print(a, 'ok')
        role('Dev', False)
        check_desk('admin')
        with page.expect_download() as csv:
            loc('.js-desk-actions button').filter(has_text='CSV').click()
        assert csv.value.suggested_filename == 'district-report.csv'
        assert open(csv.value.path(),encoding='utf8').readline().strip()=='Department,Total,Closed,Overdue,Repeat'
        click('Administration')
        loc('.js-health summary').click()
        click('Check now')
        loc('.js-health [role=status]').filter(has_text='Operational').wait_for()
        page.route('**/api/v1/system/health', lambda route: route.fulfill(status=503, json={'status':'degraded'}))
        click('Check now')
        loc('.js-health [role=status]').filter(has_text='Unavailable').wait_for()
        page.unroute('**/api/v1/system/health')
        for language in ('मराठी','हिन्दी','English'):
            click(language)
            page.set_viewport_size(dict(width=390,height=844))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),language
        page.set_viewport_size(viewport)
        page.wait_for_load_state('networkidle')
        click('Inbox')
        page.get_by_text('Evidence access history', exact=False).wait_for()
        role('Mira')
        action('REWORK')
        loc('[data-action=ASSIGN]').wait_for(state='detached')
        assert not loc('[data-action=REWORK]').count()
        click('Sign out')
        loc('[name=credential]').wait_for()
        assert c.request.post(endpoint, data=login).status == 401
        print('signout ok')
        b.close()
finally:
    if proc:
        proc.stdin.close()
        proc.wait(timeout=12)
