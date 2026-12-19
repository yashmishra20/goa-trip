import { AutoTokenizer, CLIPTextModelWithProjection, AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } from '@huggingface/transformers';
import fs from 'fs';
env.localModelPath = './models/'; env.allowRemoteModels = false;
const ID = 'Xenova/mobileclip_s0';
// category → several prompts (averaged); order = display order
const CATS = {
  beach:   ['a photo of a beach with sand and sea', 'people relaxing on a sandy beach', 'ocean waves on a tropical beach', 'beach shacks with sunbeds by the sea'],
  sunset:  ['a sunset over the sea', 'an orange sky at sunset', 'silhouettes of people at sunset', 'golden hour by the ocean'],
  party:   ['people partying in a nightclub', 'a crowd dancing at a concert with colorful lights', 'a dj playing music at a club', 'friends drinking at a bar at night'],
  food:    ['a photo of food on a plate', 'a meal on a restaurant table', 'a cup of coffee', 'cocktails and drinks on a table', 'fruit and snacks on a table'],
  car:     ['people sitting inside a car', 'a car on a road', 'a road trip with a car', 'driving a car on a highway'],
  pool:    ['a swimming pool', 'people in a swimming pool'],
  friends: ['a selfie of friends', 'a group of friends posing for a photo', 'portrait photo of a smiling person'],
  places:  ['an old fort with stone walls', 'a colorful old church', 'palm trees against a blue sky', 'a street in a small town', 'green landscape and river'],
};
const tok = await AutoTokenizer.from_pretrained(ID);
const textModel = await CLIPTextModelWithProjection.from_pretrained(ID, { dtype: 'fp32' });
const norm = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const emb = {};
for (const [k, prompts] of Object.entries(CATS)) {
  const inputs = tok(prompts, { padding: 'max_length', truncation: true });
  const { text_embeds } = await textModel(inputs);
  const d = text_embeds.dims[1], data = text_embeds.data, avg = new Array(d).fill(0);
  for (let i = 0; i < prompts.length; i++) { const v = norm(Array.from(data.slice(i * d, (i + 1) * d))); v.forEach((x, j) => avg[j] += x); }
  emb[k] = norm(avg).map(x => +x.toFixed(5));
}
fs.writeFileSync('cats.json', JSON.stringify(emb));
console.log('dim', emb.beach.length);
// test with the same quantized vision model the browser will use
const proc = await AutoProcessor.from_pretrained(ID);
const vis = await CLIPVisionModelWithProjection.from_pretrained(ID, { dtype: process.env.VD || 'q8' });
for (const f of fs.readdirSync('frames')) {
  const img = await RawImage.read('frames/' + f);
  const { image_embeds } = await vis(await proc(img));
  const v = norm(Array.from(image_embeds.data));
  const scores = Object.entries(emb).map(([k, e]) => [k, e.reduce((a, x, i) => a + x * v[i], 0)]).sort((a, b) => b[1] - a[1]);
  console.log(f.padEnd(12), scores.slice(0, 3).map(([k, s]) => k + ':' + s.toFixed(3)).join('  '));
}
