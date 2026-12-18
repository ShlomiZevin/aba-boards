// Pictures + voices for a Start Doing video, with a running cost ledger (budget: $1.50 for the whole video).
//   node gen.mjs <video id> image <prompt name> <out.png> <low|medium> <WxH> [ref.png ...]
//   node gen.mjs <video id> voices <takes.json>   (takes.json: [{id, who, tts}])
import fs from 'node:fs';
const [ID, ...ARGS] = process.argv.slice(2);
const D = 'C:/workspace/aba/game-assets/videos/' + ID + '/';
const BUDGET = 1.5;
const env = Object.fromEntries(fs.readFileSync('C:/workspace/aba/aba-boards/server/.env', 'utf8').split(/\r?\n/)
  .map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, '')]));
const LEDGER = D + 'ledger.jsonl';
const total = () => (fs.existsSync(LEDGER) ? fs.readFileSync(LEDGER, 'utf8').trim().split('\n').filter(Boolean).reduce((s, l) => s + JSON.parse(l).usd, 0) : 0);
const spend = (what, usd) => { fs.appendFileSync(LEDGER, JSON.stringify({ what, usd: +usd.toFixed(5) }) + '\n'); console.log(`${what}: $${usd.toFixed(4)} (total $${total().toFixed(3)})`); };
if (total() > BUDGET - 0.06) { console.error('budget nearly used up: $' + total().toFixed(3)); process.exit(1); }

const [cmd, ...a] = ARGS;
if (cmd === 'image') {
  const [name, out, quality, size, ...refs] = a;
  const f = { model: 'gpt-image-2.6-sunburst', prompt: fs.readFileSync(`${D}prompts/${name}.txt`, 'utf8').trim(), size, quality, n: 1, output_format: 'png' };
  if (name.startsWith('icon')) f.background = 'transparent';
  let res;
  if (refs.length) {
    const form = new FormData();
    for (const [k, v] of Object.entries(f)) form.append(k, String(v));
    for (const r of refs) form.append('image[]', new Blob([fs.readFileSync(D + r)], { type: 'image/png' }), r.split('/').pop());
    res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form });
  } else {
    res = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(f) });
  }
  const j = await res.json();
  if (!res.ok) { console.error(out, j?.error?.message); process.exit(1); }
  fs.writeFileSync(D + out, Buffer.from(j.data[0].b64_json, 'base64'));
  const u = j.usage || {}, d = u.input_tokens_details || {};
  const img = d.image_tokens || 0, txt = d.text_tokens ?? ((u.input_tokens || 0) - img);
  spend(`image ${out} ${quality} (${img} in, ${u.output_tokens} out)`, (txt * 5 + img * 8 + (u.output_tokens || 0) * 30) / 1e6);
} else if (cmd === 'voices') {
  const V = { nar: 'ZiofZHcEBTn5sRySe5h8', ron: 's0T0DT6EAPeX57MQpn3I', dani: 's0T0DT6EAPeX57MQpn3I' };
  for (const l of JSON.parse(fs.readFileSync(D + a[0], 'utf8'))) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${V[l.who]}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ text: l.tts, model_id: 'eleven_v4', language_code: 'he', voice_settings: { stability: 0.4, similarity_boost: 0.75 } }),
    });
    if (!res.ok) { console.error(l.id, res.status, (await res.text()).slice(0, 200)); continue; }
    fs.writeFileSync(`${D}voice/${l.id}.mp3`, Buffer.from(await res.arrayBuffer()));
    spend(`voice ${l.id} (${l.tts.length} chars)`, l.tts.length * 0.0003);   // conservative: $0.30 per 1000 characters
  }
}
