// 17/12/2026 (Patry): manda los avisos de OnlyReptil a los móviles suscritos (Patry y Martín: todos a todos).
// Modo "prueba": un aviso de prueba. Modo "diario" (7:00 de España): los avisos que la app dejó
// programados (config/avisosProg) para hoy y los 3 días anteriores que no se enviaran, sin repetir
// (config/avisosEnviados). Deja el estado para la vigilancia de la app (config/avisosEstado).
// Lee la nube (Firestore del proyecto onlyreptil) con la cuenta de servicio del secreto FIREBASE_SA.
// OJO: este repositorio es PÚBLICO y sus registros también: aquí NUNCA se escribe en pantalla
// ningún dato (ni textos de avisos, ni nombres, ni chips, ni aparatos): solo recuentos.
import admin from 'firebase-admin';
import webpush from 'web-push';

const modo = process.argv[2] === 'diario' ? 'diario' : 'prueba';
let sa = {};
try { sa = JSON.parse(process.env.FIREBASE_SA || '{}'); } catch (e) {}
if (!sa.private_key) { console.error('Falta el secreto FIREBASE_SA (o no es un JSON válido).'); process.exit(1); }

// Fecha y hora de España (cambia sola con el horario de verano)
const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
const hoy = `${partes.year}-${partes.month}-${partes.day}`, hora = parseInt(partes.hour, 10);
const sumaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// GitHub lanza el diario a las 5:00 y a las 6:00 UTC: solo sigue la ejecución que cae a partir de las 7:00 de España.
if (modo === 'diario' && hora < 7) { console.log('Aún no son las 7:00 en España; lo hará la siguiente ejecución.'); process.exit(0); }

admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore();
const cfg = (id) => db.collection('config').doc(id);

const estado = { ultima: new Date().toISOString(), modo, enviados: 0, fallos: 0, caducados: [] };
const guardarEstado = async () => { if (modo !== 'diario') return; try { await cfg('avisosEstado').set(estado); } catch (e) { console.log('No se pudo guardar el estado'); } };

// Suscripciones: config/pushSubs { subs: { <idAparato>: {endpoint, p256dh, auth, vapidPub, vapidPriv, updatedAt, caducado?} } }
const subsDoc = await cfg('pushSubs').get();
const subs = (subsDoc.exists && subsDoc.data().subs) || {};
// Un móvil que dijo "ya no acepto avisos" (404/410) no se vuelve a intentar hasta que se reactive en la app
const lista = Object.entries(subs).map(([id, s]) => ({ ...s, _id: id }))
  .filter(s => s.endpoint && s.vapidPub && s.vapidPriv && !s.deleted && !(s.caducado && !(s.updatedAt > s.caducado)));
console.log('Aparatos suscritos: ' + lista.length);

let mensajes = [], enviados = {};
const refEnv = cfg('avisosEnviados');
if (modo === 'prueba') {
  mensajes = [{ title: 'OnlyReptil · Prueba', body: 'Si ves esto, los avisos funcionan ✅', tag: 'prueba' }];
} else {
  const progDoc = await cfg('avisosProg').get();
  const prog = progDoc.exists ? progDoc.data() : {};
  const e = await refEnv.get(); enviados = (e.exists && e.data().ids) || {};
  const desde = sumaDias(hoy, -3); // si un día GitHub no se ejecutó, se recuperan los de los 3 días anteriores
  const items = (prog.items || []).filter(x => x && x.id && x.fecha && x.fecha <= hoy && x.fecha >= desde && !enviados[x.id]).slice(0, 40);
  console.log('Avisos para hoy: ' + items.length + (prog.gen ? ' · lista calculada hace ' + Math.floor((Date.now() - Date.parse(prog.gen)) / 86400000) + ' día(s)' : ' · sin lista'));
  // 22/12/2026 (Patry): UN SOLO aviso al día con todos los asuntos (una línea cada uno). Al tocarlo,
  // la app abre la lista "Avisos de hoy" (config/avisosHoy), desde donde se va a cada pantalla.
  if (items.length) {
    const nav = { p: 'hoy' };
    mensajes = [{ ids: items.map(x => x.id), title: `OnlyReptil · ${items.length} aviso${items.length === 1 ? '' : 's'} hoy`,
      body: items.map(x => '• ' + (x.body || '')).join('\n'), tag: 'resumen-' + hoy, nav,
      url: './OnlyReptil.html?av=' + encodeURIComponent(JSON.stringify(nav)) }];
    // Lista del día para la app (si se ejecuta dos veces el mismo día, se suma a la de hoy)
    const hd = await cfg('avisosHoy').get();
    const previa = hd.exists && hd.data().fecha === hoy ? (hd.data().items || []) : [];
    const ya = new Set(previa.map(x => x.id));
    await cfg('avisosHoy').set({ fecha: hoy, items: previa.concat(items.filter(x => !ya.has(x.id)).map(x => ({ id: x.id, fecha: x.fecha, body: x.body || '', nav: x.nav || null }))), creado: new Date().toISOString() });
  } else {
    const hd = await cfg('avisosHoy').get();
    if (!(hd.exists && hd.data().fecha === hoy)) await cfg('avisosHoy').set({ fecha: hoy, items: [], creado: new Date().toISOString() });
  }
}
if (!lista.length) { await guardarEstado(); process.exit(0); }

let ok = 0, fallos = 0; const okIds = new Set();
for (const s of lista) {
  for (const m of mensajes) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: m.title, body: m.body, tag: m.tag, url: m.url, nav: m.nav }),
        { TTL: 12 * 3600, urgency: 'normal', vapidDetails: { subject: 'https://okartap.github.io/onlyreptil/', publicKey: s.vapidPub, privateKey: s.vapidPriv } }
      );
      ok++; (m.ids || []).forEach(id => okIds.add(id));
    } catch (e) {
      fallos++;
      console.log('Fallo al enviar → ' + (e.statusCode || 'error'));
      if ((e.statusCode === 404 || e.statusCode === 410) && !estado.caducados.includes(s._id)) {
        estado.caducados.push(s._id); // ese móvil ya no acepta avisos
        try { await cfg('pushSubs').update({ [`subs.${s._id}.caducado`]: estado.ultima }); } catch (x) {}
      }
    }
  }
}
if (modo === 'diario' && okIds.size) {
  const limite = sumaDias(hoy, -120), nuevo = {};
  for (const [k, f] of Object.entries(enviados)) if (f >= limite) nuevo[k] = f; // se olvidan los de hace más de 4 meses
  for (const k of okIds) nuevo[k] = hoy;
  await refEnv.set({ ids: nuevo, actualizado: new Date().toISOString() });
}
estado.enviados = ok; estado.fallos = fallos; await guardarEstado();
console.log('Enviados: ' + ok + ' · Fallos: ' + fallos);
process.exit(fallos && !ok ? 1 : 0);
