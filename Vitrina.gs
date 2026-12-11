/**
 * Vitrina.gs — Eventos VM en Tiendas Catrachas (molinasoluciones.com)
 * -------------------------------------------------------------------
 * Cómo instalarlo (no hay que tocar el código que ya tenés):
 *  1. En el editor de Apps Script tocá  +  › Secuencia de comandos  y llamalo "Vitrina".
 *  2. Pegá todo este archivo y guardá.
 *  3. Implementar › Administrar implementaciones › lápiz › Versión: Nueva versión › Implementar.
 *
 * Qué agrega:
 *  • vitrina      → la app del negocio guarda (o apaga) su vitrina: fotos, precios y datos públicos del negocio.
 *  • vitrinaVer   → la página pública ?v=<código> lee una vitrina.
 *  • vitrinas     → el sitio de Tiendas Catrachas lee todas las vitrinas encendidas.
 * Las vitrinas se guardan en un archivo aparte de Drive ("Vitrinas – Tiendas Catrachas.json"), en la misma carpeta de datos.
 * Nunca se publican datos de clientes ni el ID de la cuenta: la vitrina tiene su propio código público al azar.
 * Una vitrina deja de verse sola si la cuenta está Bloqueada o si se le venció la prueba sin activarse.
 */
var VIT_ACCIONES = ['vitrina', 'vitrinaVer', 'vitrinas'];
var VIT_ARCHIVO = 'Vitrinas – Tiendas Catrachas.json';

// Se conecta solo: envuelve la función atender() del Código.gs para atender primero estas acciones.
if (typeof atender === 'function' && !atender._vit) {
  var _vitAtenderOriginal = atender;
  atender = function (b) { var r = vitrinaAccion(b); return r || _vitAtenderOriginal(b); };
  atender._vit = true;
}

function vitArchivo_() {
  var pr = PropertiesService.getScriptProperties(), id = pr.getProperty('VIT_FILE');
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  var carpeta;
  try { carpeta = DriveApp.getFolderById(pr.getProperty('DATA_FOLDER')); } catch (e) { carpeta = DriveApp.getRootFolder(); }
  var f = carpeta.createFile(VIT_ARCHIVO, '{}', MimeType.PLAIN_TEXT);
  pr.setProperty('VIT_FILE', f.getId());
  return f;
}
function vitLeer_(f) { try { return JSON.parse(f.getBlob().getDataAsString('UTF-8') || '{}') || {}; } catch (e) { return {}; } }

// Estado de las cuentas (por ID), leído de la hoja Licencias por el nombre de las columnas
function vitCuentas_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Licencias'), o = {};
  if (!sh) return o;
  var v = sh.getDataRange().getValues(), h = v[0].map(String);
  var cID = h.indexOf('ID'), cES = h.indexOf('Estado'), cVE = h.indexOf('Vence prueba');
  if (cID < 0) return o;
  var ahora = Date.now();
  for (var i = 1; i < v.length; i++) {
    var est = String(cES >= 0 ? v[i][cES] : 'Prueba').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    var vence = cVE >= 0 && v[i][cVE] ? new Date(v[i][cVE]).getTime() : 0;
    o[String(v[i][cID])] = est !== 'bloqueada' && (est === 'activa' || !vence || vence > ahora);
  }
  return o;
}

function vitLimpia_(x) {
  var t = function (s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); };
  var foto = function (f) { f = String(f || ''); return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(f) && f.length < 400000 ? f : ''; };
  return {
    vid: t(x.vid, 16), neg: t(x.neg, 80), ciudad: t(x.ciudad, 40), frase: t(x.frase, 80), sobre: t(x.sobre, 300),
    tel: t(x.tel, 30), dir: t(x.dir, 120), eslogan: t(x.eslogan, 80), tema: t(x.tema, 20), logo: foto(x.logo),
    items: (x.items || []).slice(0, 60).map(function (i) {
      return { id: t(i.id, 40), tipo: i.tipo === 'paq' ? 'paq' : 'art', nombre: t(i.nombre, 90), cat: t(i.cat, 40), foto: foto(i.foto),
        precio: Math.max(0, Math.round(Number(i.precio) || 0)), unidad: t(i.unidad, 20), desc: t(i.desc, 400) };
    }).filter(function (i) { return i.nombre && i.precio > 0; })
  };
}

function vitrinaAccion(b) {
  if (!b || VIT_ACCIONES.indexOf(b.accion) < 0) return null;

  if (b.accion === 'vitrinaVer' || b.accion === 'vitrinas') {
    var d0 = vitLeer_(vitArchivo_()), ok = vitCuentas_();
    if (b.accion === 'vitrinaVer') {
      var e = d0[String(b.vid || '')];
      if (!e || !ok[e.owner]) return { ok: false, msg: 'Esta vitrina no está disponible.' };
      return { ok: true, vitrina: e.v, actualizado: e.act };
    }
    var lista = [];
    Object.keys(d0).forEach(function (k) { var e = d0[k]; if (e && ok[e.owner]) lista.push({ vid: k, actualizado: e.act, vitrina: e.v }); });
    return { ok: true, vitrinas: lista };
  }

  // vitrina: la guarda o la apaga la app del negocio (con el ID de su cuenta)
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var id = String(b.id || '');
    if (!/^[a-z0-9-]{8,80}$/i.test(id) || !(id in vitCuentas_())) return { ok: false, msg: 'Cuenta no encontrada' };
    var f = vitArchivo_(), d = vitLeer_(f), vid = String(b.vid || '');
    Object.keys(d).forEach(function (k) { if (d[k] && d[k].owner === id && (!b.on || k !== vid)) delete d[k]; });
    if (b.on && b.vitrina) {
      if (!/^[a-z0-9]{6,16}$/.test(vid)) return { ok: false, msg: 'Código de vitrina no válido' };
      if (d[vid] && d[vid].owner !== id) return { ok: false, msg: 'Código de vitrina en uso' };
      var v = vitLimpia_(b.vitrina); v.vid = vid;
      if (!v.ciudad) return { ok: false, msg: 'Escribí la ciudad de tu negocio' };
      d[vid] = { owner: id, act: Date.now(), v: v };
    }
    var txt = JSON.stringify(d);
    if (txt.length > 20000000) return { ok: false, msg: 'La vitrina es muy grande: quitá algunas fotos' };
    f.setContent(txt);
    return { ok: true, vitrina: !!(b.on && b.vitrina) };
  } finally {
    lock.releaseLock();
  }
}
