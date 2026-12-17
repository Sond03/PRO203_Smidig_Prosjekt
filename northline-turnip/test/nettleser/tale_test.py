# H8a-c: nettlesertest av tale til tekst med simulert talegjenkjenning.
# Krever Python, Playwright (pip install playwright, playwright install chromium) og at appen kjorer.
# Sjekker at Send avvik er last mens teksten fra tale ikke er sjekket, og apen etter "Teksten stemmer".
import asyncio
from playwright.async_api import async_playwright
import os
UT=os.environ.get("UT", "./")
BASE=os.environ.get("BASE", "http://localhost:3000/")
FAKE = """
class FalskTale {
  constructor(){ this.lang=''; }
  start(){ window.__tale=this; setTimeout(()=>{ this.onstart && this.onstart();
    setTimeout(()=>{ this.onresult && this.onresult({resultIndex:0, results:[Object.assign([{transcript:'sjakten i tredje etasje er tegnet feil og må flyttes 20 cm mot vest'}],{isFinal:true})]}); },100);},50); }
  stop(){ setTimeout(()=>{ this.onend && this.onend(); },50); }
}
window.webkitSpeechRecognition = FalskTale; window.SpeechRecognition = FalskTale;
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width':440,'height':900}, device_scale_factor=2)
        await ctx.add_init_script(FAKE)
        pg = await ctx.new_page()
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE)
        await pg.click('[data-epost="ingrid@fjordprosjekt.test"]'); await pg.wait_for_timeout(300)
        await pg.click('[data-gaa="avvik"]'); await pg.wait_for_timeout(400)
        await pg.click('#feltSted [data-handling="bekreft"]')
        tel = await pg.query_selector('.telefon')
        await pg.click('#taleAvvik .mic'); await pg.wait_for_timeout(400)
        await tel.screenshot(path=UT+'tale_lytter.png')
        await pg.click('#taleAvvik .mic'); await pg.wait_for_timeout(400)
        await tel.screenshot(path=UT+'tale_sjekk.png')
        d1 = await pg.eval_on_selector('#sendAvvik','e=>e.disabled')
        await pg.click('#taleAvvik .bekreft'); await pg.wait_for_timeout(200)
        d2 = await pg.eval_on_selector('#sendAvvik','e=>e.disabled')
        await pg.click('#sendAvvik'); await pg.wait_for_timeout(500)
        await pg.click('[data-gaa="hjem"]'); await pg.click('#loggUt'); await pg.wait_for_timeout(300)
        await pg.click('[data-epost="kari@fjordprosjekt.test"]'); await pg.click('[data-gaa="leder-avvik"]'); await pg.wait_for_timeout(500)
        txt = await pg.inner_text('#lederAvvikListe')
        assert d1 and not d2 and 'snakket inn' in txt and not errs, (d1, d2, errs)
        print('OK: Send last under sjekk, apen etter sjekk, kvalitetsleder ser at avviket er snakket inn')
        await b.close()
asyncio.run(main())
