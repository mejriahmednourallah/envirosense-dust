// Evaluate the exported tree model in the browser, from the same JSON the Python gateway loads.
// Schema: {format, features[], base, trees[{nodes:[{f,t,l,r,v}]}]}; f = -1 marks a leaf.

export function evaluate(model, features) {
  const x = model.features.map((k) => {
    const v = features[k];
    if (!Number.isFinite(v)) throw new Error(`feature ${k} missing`);
    return v;
  });
  if (model.format === 'linear-v1') {
    return (model.bias ?? 0) + model.weights.reduce((s, w, i) => s + w * x[i], 0);
  }
  if (model.format !== 'trees-v1') throw new Error(`unsupported model format ${model.format}`);
  let total = model.base ?? 0;
  for (const tree of model.trees) {
    const nodes = tree.nodes;
    let i = 0;
    let guard = 0;
    while (nodes[i].f >= 0 && guard++ < 1000) {
      const n = nodes[i];
      i = x[n.f] <= n.t ? n.l : n.r;
    }
    total += nodes[i].v;
  }
  return total;
}
