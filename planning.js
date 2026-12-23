// Shared by the offline tracker and the Windows backup validator.
const Planning = (() => {
  const tiers = ['No flag', 'Mild', 'Notable', 'High'];
  const trends = ['Rising', 'Steady', 'Falling', 'Mixed'];
  const norm = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const athleteKey = r => r.source?.kind === 'trackman'
    ? 'TrackMan:' + JSON.stringify([norm(r.source.team), r.source.id ? 'id' : 'name', r.source.id || norm(r.athlete)])
    : r.source?.kind === 'roster' ? 'Roster:' + JSON.stringify(r.source.id) : norm(r.athlete);

  // Compare the most recent three eligible dates, not a mix of pitch types
  // or the first and last sessions in a season. Use unrounded means.
  function direction(points) {
    if (points.length < 3) return null;
    const [a, b, c] = points.slice(-3).map(p => p.velo);
    const step = 0.25 - 1e-9;
    if (b - a >= step && c - b >= step) return 'Rising';
    if (a - b >= step && b - c >= step) return 'Falling';
    if (Math.max(a, b, c) - Math.min(a, b, c) < 0.5 - 1e-9) return 'Steady';
    return 'Mixed';
  }

  function grade(points) {
    const previous = points.slice(0, -1).map(p => p.velo).sort((a, b) => a - b);
    const baseline = previous.length === 3 ? previous[1] : (previous[0] + previous[1]) / 2;
    const delta = points.at(-1).velo - baseline;
    const drop = -delta + 1e-9;
    const tier = drop >= 2 ? 'High' : drop >= 1 ? 'Notable' : drop >= 0.5 ? 'Mild' : 'No flag';
    return {baseline, delta, tier, trend:direction(points)};
  }

  // A snapshot is independent of mutable template IDs and contains no
  // recipient, consent, send state or live references to pitch rows.
  function point({date, session, n, effort, velo}) {
    return {date, session, n, effort, velo};
  }
  const byDate = (key, date) => JSON.stringify([key, date]);
  const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
  const text = (s, limit, required = true) => typeof s === 'string' && s.length <= limit &&
    (!required || !!s.trim()) && !s.includes('\0');
  function validate(a) {
    const manual = a?.manualSession !== undefined;
    if (!a || !text(a.key, 32768) || !text(a.player, 2048) || !text(a.pitch, 2048) ||
        !text(a.name, 80) || !text(a.body, 8000) || !text(a.note, 600, false) ||
        (manual ? a.read !== null || !text(a.manualSession, 2048, false) : !trends.includes(a.read)) || !validDate(a.date) ||
        (a.practice !== '' && (!validDate(a.practice) || a.practice < a.date)) ||
        !Number.isSafeInteger(a.savedAt) || a.savedAt < 0 || a.savedAt > 8640000000000000 ||
        !Array.isArray(a.points) || (manual ? a.points.length !== 0 : ![3, 4].includes(a.points.length)) ||
        a.points.some((p, i) => !p || !validDate(p.date) || !text(p.session, 2048, false) ||
          !Number.isSafeInteger(p.n) || p.n < 5 || !Number.isFinite(p.velo) || p.velo <= 0 ||
          !Number.isInteger(p.effort) || p.effort < 1 || p.effort > 100 ||
          (i && p.date <= a.points[i - 1].date)) ||
        (!manual && a.points.at(-1).date !== a.date) ||
        a.points.some(p => Math.abs(p.effort - a.points.at(-1).effort) > 10))
      throw Error('Invalid practice assignment. Check the plan, dates and comparison data.');
    const {key, player, pitch, date, practice, read, name, body, note, savedAt} = a;
    return {key, player, pitch, date, practice, read, name, body, note, savedAt, points:a.points.map(point),
      ...(manual ? {manualSession:a.manualSession} : {})};
  }
  function readAssignments(raw, rows) {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > rows.length) throw Error('Invalid assignment list.');
    if (!raw.length) return [];
    const outings = new Set(rows.map(r => byDate(athleteKey(r), r.date)));
    return raw.map(item => {
      const a = validate(item);
      if (!outings.delete(byDate(a.key, a.date))) throw Error('Duplicate or unmatched practice assignment.');
      return a;
    });
  }

  // A follow-up is descriptive only. Never compare two different pitches,
  // regraded source data, or sessions before the intended practice.
  function followUp(a, sessions, type) {
    if (a.manualSession !== undefined || norm(a.pitch) !== type) return null;
    const source = sessions.find(s => s.date === a.date && s.session === a.points.at(-1).session);
    if (!source?.points || JSON.stringify(a.points) !== JSON.stringify(source.points)) return null;
    const counts = new Map();
    for (const s of sessions) counts.set(s.date, (counts.get(s.date) || 0) + 1);
    if (counts.get(a.date) !== 1) return null;
    const next = sessions.find(s => s.date > a.date && s.date >= a.practice &&
      !s.excluded && counts.get(s.date) === 1 && s.n >= 5 && s.effort != null &&
      Math.abs(s.effort - source.effort) <= 10);
    return next ? {date:next.date, effort:next.effort, velo:next.velo, delta:next.velo - source.velo} : null;
  }

  function isCurrent(a, player, pen) {
    if (!pen || pen.date !== a.date || a.key !== player.key || a.player !== player.name ||
        a.date !== player.date || player.identity.collision || player.sessions.size !== 1) return false;
    const source = player.identity.source;
    if (a.manualSession !== undefined) {
      return !!source?.id && (source.kind === 'roster' || (source.kind === 'trackman' && !!source.team)) &&
        pen.session === a.manualSession && player.sessions.has(a.manualSession);
    }
    return (!source || !!source.id) && !!pen.points && JSON.stringify(a.points) === JSON.stringify(pen.points);
  }

  // Editable starting points are separate from the coach's saved library.
  // No template sets a workload from a velocity reading.
  const starters = {
    Rising: ['Sequence work', 'Use the volume and effort we agreed on. Call the count and target before each pitch. Pair your primary pitch with a secondary and log which sequence you could repeat.'],
    Steady: ['Command check', 'Stay with your scheduled workload. Pick a target before each pitch, chart the miss direction and bring your most consistent location to our check-in.'],
    Falling: ['Check-in and review', 'Check in with me before throwing. Bring your last two session logs and note anything that changed in your warm-up, setting or effort. We’ll agree on today’s work together.'],
    Mixed: ['Repeatability review', 'Review the last two outings with me. Compare the setting, routine and intent. Choose one cue to repeat during the work we agree on and log how it felt.'],
    Review: ['Video review', 'Bring one representative clip from each of your last two outings. Mark release and target, then meet with me to compare them and set the next practice goal.'],
    Record: ['Session log', 'Bring your session notes to our next meeting. Record the setting, planned effort, actual effort and one adjustment you would keep.']
  };
  function options(plans, tier, read) {
    const fit = p => p.tier !== tier ? 3 : p.trend === read ? 0 : !p.trend ? 1 : 2;
    const own = [...plans].sort((a, b) => fit(a) - fit(b));
    const reviewFirst = {Falling:'Falling', Mixed:'Mixed', Steady:'Review', Rising:'Record'};
    const first = tier === 'High' || tier === 'Notable' ? reviewFirst[read] : read;
    const defaults = [...new Set([first, ...Object.keys(starters)])].map(key => {
      const [name, body] = starters[key];
      return {id:'starter-' + key, name, body, group:'Starters'};
    });
    return [
      ...own.filter(p => fit(p) < 2).map(p => ({...p, group:'Matching plans'})),
      ...defaults,
      ...own.filter(p => fit(p) >= 2).map(p => ({...p, group:'Other saved plans'}))
    ];
  }
  return {tiers, trends, norm, athleteKey, point, grade, direction, validate, readAssignments, isCurrent, followUp, options};
})();
if (typeof module !== 'undefined') module.exports = Planning;
