'use strict';
(function () {
  const vscode = acquireVsCodeApi();
  const D = self.VenturiDeclare;
  const $ = s => document.querySelector(s);
  const body = $('#rows');

  const select = (name, values, value) => {
    const s = document.createElement('select');
    s.name = name;
    for (const v of values) s.add(new Option(v || '—', v));
    s.value = value;
    return s;
  };
  const field = (name, type, value, placeholder) => {
    const i = document.createElement('input');
    i.name = name; i.type = type; i.spellcheck = false;
    if (type === 'checkbox') i.checked = !!value; else { i.value = value ?? ''; i.placeholder = placeholder; }
    return i;
  };

  /** Une nouvelle ligne reprend direction, type et largeur de la précédente : seul le nom reste à taper. */
  function addRow(from = { dir: 'input', kind: 'wire', signed: false, width: '' }) {
    const tr = document.createElement('tr');
    const remove = document.createElement('button');
    remove.textContent = '×'; remove.title = 'Supprimer la ligne'; remove.tabIndex = -1;
    remove.onclick = () => { tr.remove(); if (!body.children.length) addRow(); update(); };
    for (const el of [
      select('dir', ['input', 'output', 'inout', ''], from.dir),
      select('kind', ['wire', 'reg', 'logic', ''], from.kind),
      field('signed', 'checkbox', from.signed),
      field('width', 'text', from.width, '1'),
      field('names', 'text', '', 'nom, nom…'),
      remove
    ]) { const td = document.createElement('td'); td.append(el); tr.append(td); }
    body.append(tr);
    return tr;
  }

  const read = tr => ({
    dir: tr.querySelector('[name=dir]').value, kind: tr.querySelector('[name=kind]').value,
    signed: tr.querySelector('[name=signed]').checked, width: tr.querySelector('[name=width]').value,
    names: tr.querySelector('[name=names]').value
  });
  const rows = () => [...body.children].map(read);
  const mode = () => $('[name=mode]:checked').value;

  function update() {
    const all = rows();
    const errors = all.flatMap((r, i) => D.check(r).map(e => `ligne ${i + 1} : ${e}`));
    const names = all.flatMap(r => D.splitNames(r.names));
    const twice = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
    if (twice.length) errors.push(`déclaré deux fois : ${twice.join(', ')}`);
    $('#errors').textContent = errors.join('\n');
    const text = D.generate(all, mode());
    $('#preview').textContent = text;
    $('#insert').disabled = !text || errors.length > 0;
  }

  const insert = () => { if (!$('#insert').disabled) vscode.postMessage({ type: 'insert', rows: rows(), mode: mode() }); };
  const next = () => { const tr = addRow(read(body.lastElementChild)); tr.querySelector('[name=names]').focus(); update(); };

  document.addEventListener('input', update);
  document.addEventListener('change', update);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') vscode.postMessage({ type: 'close' });
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); insert(); }
    else if (e.key === 'Enter' && e.target.closest('#rows')) {
      e.preventDefault();
      const tr = e.target.closest('tr');
      if (tr.nextElementSibling) tr.nextElementSibling.querySelector('[name=names]').focus(); else next();
    }
  });
  $('#add').onclick = next;
  $('#insert').onclick = insert;
  $('#where').textContent = `${document.body.dataset.file} · ligne ${document.body.dataset.line}`;
  $(`[name=mode][value=${document.body.dataset.mode}]`).checked = true;
  addRow().querySelector('[name=names]').focus();
  update();
})();
