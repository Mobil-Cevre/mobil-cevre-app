// Hesap motoru yardımcıları (DOM'suz, test edilebilir)
export const G = 9.81;

export function fmt(v, d) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (d == null) d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6;
  return v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}

// Sonuç satırı
export const R = (label, value, unit = '', opts = {}) => ({ label, value, unit, ...opts });
// Kontrol satırı: ok true/false/null(bilgi)
export const C = (label, ok, text) => ({ label, ok, text });

// Bisection (f(a), f(b) zıt işaretli olmalı)
export function bisect(f, a, b, tol = 1e-10, it = 200) {
  let fa = f(a);
  for (let i = 0; i < it; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (Math.abs(b - a) < tol) return m;
    if (fa * fm <= 0) b = m;
    else {
      a = m;
      fa = fm;
    }
  }
  return (a + b) / 2;
}

// ---------- Dairesel kesit, Manning ----------
// θ: merkez açısı (rad). h/D = (1 - cos(θ/2))/2
export function circ(D, theta) {
  const A = (D * D / 8) * (theta - Math.sin(theta));
  const P = (D * theta) / 2;
  return { A, P, R: P > 0 ? A / P : 0, hD: (1 - Math.cos(theta / 2)) / 2 };
}
export function manningQ(n, A, R, S) {
  return (1 / n) * A * Math.pow(R, 2 / 3) * Math.sqrt(S);
}
const THETA_QMAX = 5.27810713; // h/D ≈ 0,938: kısmi dolu maksimum debi

/** D (m), S (m/m), n, Q (m³/s) → kısmi dolu akış */
export function manningPartial(D, S, n, Q) {
  const full = circ(D, 2 * Math.PI);
  const Qfull = manningQ(n, full.A, full.R, S);
  const vfull = Qfull / full.A;
  const qmax = (() => {
    const c = circ(D, THETA_QMAX);
    return manningQ(n, c.A, c.R, S);
  })();
  if (Q <= 0) return { Qfull, vfull, Qmax: qmax, hD: 0, v: 0, ok: true };
  if (Q > qmax) return { Qfull, vfull, Qmax: qmax, hD: NaN, v: NaN, ok: false };
  const th = bisect((t) => {
    const c = circ(D, t);
    return manningQ(n, c.A, c.R, S) - Q;
  }, 1e-6, THETA_QMAX);
  const c = circ(D, th);
  return { Qfull, vfull, Qmax: qmax, hD: c.hD, v: Q / c.A, A: c.A, R: c.R, theta: th, ok: true };
}

// ---------- Basınçlı boru ----------
export function hazenWilliamsHf(Q, D, L, C) {
  return (10.67 * L * Math.pow(Q, 1.852)) / (Math.pow(C, 1.852) * Math.pow(D, 4.87));
}
export function hazenWilliamsD(Q, L, C, hf) {
  return Math.pow((10.67 * L * Math.pow(Q, 1.852)) / (Math.pow(C, 1.852) * hf), 1 / 4.87);
}
// Suyun kinematik viskozitesi (m²/s), Poiseuille yaklaşımı
export function nuWater(T) {
  return 1.792e-6 / (1 + 0.0337 * T + 0.000221 * T * T);
}
export function swameeJain(eps, D, Re) {
  if (Re < 2000) return 64 / Re;
  return 0.25 / Math.pow(Math.log10(eps / (3.7 * D) + 5.74 / Math.pow(Re, 0.9)), 2);
}

// Standart çaplar (iç çap kabulü, mm)
export const DN_SU = [50, 63, 75, 80, 90, 100, 110, 125, 150, 160, 200, 225, 250, 300, 315, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1200];
export const DN_KANAL = [200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000];
