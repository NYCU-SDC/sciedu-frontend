"""Package the 2026-12-23 CCM simulations with a parent-message bridge.

Usage: python3 tools/ccm-v2/prepare_simulations.py /path/to/supplied/html/folder

The supplied HTML is kept byte for byte: one <script> is inserted before </body>.
Any anchor that is missing or ambiguous stops the build, so a revised source file
can never be packaged without a working bridge.
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PUBLIC = 'public/simulations/ccm/v2'

# Shared protocol. Same message types as v1; the state is only {view}.
BRIDGE = '''<script>
// SciEdu: only the current view name crosses the sandbox boundary.
(() => {
  const origin = document.referrer ? new URL(document.referrer).origin : null;
  const channel = __CHANNEL__;
  const views = __VIEWS__;
  const send = (type, state) => { if (origin) parent.postMessage({channel, type, state}, origin); };
  let synchronized = false;
  let reported;
__ADAPTER__
  const report = () => {
    const view = currentView();
    if (!synchronized || view === reported) return;
    reported = view;
    send('state', {view});
  };
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== origin || event.data?.channel !== channel) return;
    const {type, state} = event.data;
    if (type === 'hello') announce();
    else if (type === 'reset') { restart(); synchronized = true; report(); }
    // A repeated restore must not pause a simulation the student is watching.
    else if (type === 'restore' && !synchronized) {
      // Without a saved view the supplied first-time autoplay is left running.
      if (state && views.includes(state.view)) showPaused(state.view);
      synchronized = true;
      report();
    }
  });
  // Registered last, so the simulation's own handlers have already run.
  document.addEventListener('click', report);
  document.addEventListener('keydown', report);
})();
</script>
'''

HEART = '''
  const stageViews = views.slice(1);
  const currentView = () => wholeCycle ? 'full-cycle' : stageViews[selected];
  const failed = () => Boolean(video.error) || video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;
  const announce = () => { if (failed()) send('error'); else if (ready) send('ready'); };
  const restart = () => { start(); };
  const showPaused = view => {
    start(view === 'full-cycle' ? undefined : stageViews.indexOf(view));
    halt();
    wantsMotion = false;
    showMode('paused');
  };
  video.addEventListener('loadedmetadata', announce);
  video.addEventListener('error', () => send('error'));
  video.querySelector('source').addEventListener('error', () => send('error'));
'''

BLOOD = '''
  const sceneViews = views.slice(0, 3);
  const trackViews = views.slice(3, 6);
  const currentView = () => !molecule.hidden ? 'hemoglobin' : track < 0 ? sceneViews[selected] : trackViews[track];
  const images = [el('stroma'), red, platelet];
  const settled = Promise.all(images.map(image => image.complete ? image.naturalWidth > 0 :
    new Promise(resolve => {
      image.addEventListener('load', () => resolve(true));
      image.addEventListener('error', () => resolve(false));
    })));
  const announce = () => { settled.then(results => send(results.every(Boolean) ? 'ready' : 'error')); };
  const restart = () => { main(0); };
  // Labels and arrows are complete on the last frame; tapping replays the animation.
  const freeze = () => { stop(); seek(flowing() ? 0 : period()); syncSurface(); };
  const showPaused = view => {
    const scene = sceneViews.indexOf(view);
    if (scene >= 0) { main(scene); freeze(); return; }
    main(1);
    freeze();
    const index = view === 'hemoglobin' ? 0 : trackViews.indexOf(view);
    choose(index, portals[index]);
    freeze();
    if (view === 'hemoglobin') {
      // The last frame always offers this button, but it stays hidden while the page has no size yet.
      inspectHb.hidden = false;
      openHb();
    }
    document.activeElement?.blur();
  };
'''

# Every function or binding the bridge relies on must appear exactly once.
SIMULATIONS = [
    dict(
        source='q1-m1-heart-pump-simulation_心臟輸送_20261223.html',
        output='heart.html',
        id='ccm-heart-v2',
        # Order matters: the whole cycle, then the six stage buttons.
        views=['full-cycle', 'venous-return', 'ventricular-filling', 'atrial-contraction',
               'av-valves-closed', 'ventricular-contraction', 'ventricular-relaxation'],
        adapter=HEART,
        anchors=[
            "const video = document.getElementById('heart');",
            'let selected = 0;',
            'let wholeCycle = true;',
            'let ready = false;',
            'let wantsMotion = true;',
            'function halt() {',
            'function showMode(mode) {',
            'function start(index) {',
            'const stages = [[0,79], [80,303], [304,422], [423,448], [449,608], [609,639]];',
        ],
    ),
    dict(
        source='q1-m2-blood-formation-simulation_血液生成_20261223.html',
        output='blood.html',
        id='ccm-blood-v2',
        # Order matters: three scenes, three close-ups, then the molecule.
        views=['composition', 'red-marrow', 'liver', 'red-cell', 'white-cell', 'platelet', 'hemoglobin'],
        adapter=BLOOD,
        anchors=[
            'const el = id => document.getElementById(id);',
            "const red=nativeAsset('red-cell'),platelet=nativeAsset('platelet-cell');",
            "molecule=el('molecule');",
            "portals=Array.from(document.querySelectorAll('.inspect'))",
            'let selected=0,track=-1,',
            'const period=()=>',
            'const flowing=()=>',
            'function syncSurface(){',
            'function stop(){',
            'function seek(time){',
            'function main(i,restore=false){',
            'function choose(i,source){',
            'function openHb(){',
            "inspectHb=el('inspect-hb');",
            'if(track!==0||inspectHb.hidden)return;',
            '<img id="stroma"',
        ],
    ),
]
ASSET = re.compile(r'data:[^;"\']+;base64,([A-Za-z0-9+/=]+)')


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def embedded(html):
    return [sha(base64.b64decode(asset)) for asset in ASSET.findall(html)]


def package(html, spec):
    if re.search(r'(?:src|href)=["\']https?://', html):
        raise ValueError(f"{spec['source']}: unexpected external asset")
    for anchor in [*spec['anchors'], '</body>']:
        if html.count(anchor) != 1:
            raise ValueError(f"{spec['source']}: expected exactly one {anchor!r}, found {html.count(anchor)}")
    bridge = (BRIDGE.replace('__CHANNEL__', json.dumps('sciedu-' + spec['id']))
              .replace('__VIEWS__', json.dumps(spec['views']))
              .replace('__ADAPTER__', spec['adapter'].strip('\n')))
    return html.replace('</body>', bridge + '</body>')


def prepare(source, root=ROOT, record=HERE / 'simulation-source.json'):
    # Package everything first, so a rejected file leaves the committed output unchanged.
    results = []
    for spec in SIMULATIONS:
        raw = (Path(source) / spec['source']).read_bytes()
        html = raw.decode()
        packaged = package(html, spec)
        if embedded(packaged) != embedded(html):
            raise ValueError(f"{spec['source']}: embedded asset changed")
        results.append((spec, raw, packaged.encode()))
    records = []
    for spec, raw, packaged in results:
        output = f"{PUBLIC}/{spec['output']}"
        target = Path(root) / output
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(packaged)
        records.append({
            'id': spec['id'],
            'source': spec['source'],
            'sourceSha256': sha(raw),
            'output': output,
            'outputSha256': sha(packaged),
            'embeddedAssetSha256': embedded(packaged.decode()),
        })
    Path(record).write_text(json.dumps(records, ensure_ascii=False, indent=4) + '\n')
    return records


if __name__ == '__main__':
    for item in prepare(sys.argv[1]):
        print(item['output'], item['outputSha256'])
