const EARTH_RADIUS_M = 6371000;

export function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number' ||
    Number.isNaN(lat1) ||
    Number.isNaN(lon1) ||
    Number.isNaN(lat2) ||
    Number.isNaN(lon2)
  ) {
    return null;
  }
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c);
}

export function bearingDegrees(lat1, lon1, lat2, lon2) {
  const y = Math.sin(toRadians(lon2 - lon1)) * Math.cos(toRadians(lat2));
  const x =
    Math.cos(toRadians(lat1)) * Math.sin(toRadians(lat2)) -
    Math.sin(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.cos(toRadians(lon2 - lon1));
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.round((brng + 360) % 360);
}

export function bearingCardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return dirs[Math.round(deg / 45) % 8];
}

export function estimateEtaMinutes(distanceMeters, speedKmh = 42) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 1;
  return Math.max(1, Math.ceil(distanceMeters / ((speedKmh * 1000) / 60)));
}

export function calculateHoseLengths(distanceMeters, hoseLengthMeters = 25) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0;
  return Math.max(1, Math.ceil(distanceMeters / hoseLengthMeters));
}

export function computeOfflineSpatialAnalysis(lat, lon, pois = [], cuarteles = []) {
  if (typeof lat !== 'number' || typeof lon !== 'number') {
    return null;
  }

  const enrichedPois = pois.map((p) => {
    const dist = haversineMeters(lat, lon, p.latitud, p.longitud) ?? 999999;
    const deg = bearingDegrees(lat, lon, p.latitud, p.longitud);
    return {
      ...p,
      distancia_metros: dist,
      rumbo_grados: deg,
      rumbo_cardinal: bearingCardinal(deg),
      panos_25m: p.categoria === 'HIDRANTE' ? calculateHoseLengths(dist, 25) : null,
    };
  });

  const hidrantes_cercanos = enrichedPois
    .filter((p) => p.categoria === 'HIDRANTE')
    .sort((a, b) => a.distancia_metros - b.distancia_metros)
    .slice(0, 5);

  const riesgos_hazmat = enrichedPois
    .filter((p) => p.categoria === 'MATERIAL_PELIGROSO' && p.distancia_metros <= 350)
    .sort((a, b) => a.distancia_metros - b.distancia_metros)
    .map((p) => ({
      ...p,
      nivel_riesgo: p.distancia_metros <= 150 ? 'EVACUACION_INMEDIATA_150M' : 'PRECAUCION_300M',
    }));

  const centros_salud = enrichedPois
    .filter((p) => p.categoria === 'SALUD')
    .sort((a, b) => a.distancia_metros - b.distancia_metros)
    .slice(0, 3);

  const cuarteles_cercanos = cuarteles
    .map((c) => {
      const dist = haversineMeters(lat, lon, c.latitud, c.longitud) ?? 999999;
      return {
        ...c,
        distancia_metros: dist,
        distancia_km: Number((dist / 1000).toFixed(1)),
        eta_min: estimateEtaMinutes(dist, 50),
      };
    })
    .sort((a, b) => a.distancia_metros - b.distancia_metros);

  const advertencias_tacticas = [];
  if (hidrantes_cercanos.length > 0) {
    const h = hidrantes_cercanos[0];
    advertencias_tacticas.push(
      `[Caché Offline] Hidrante "${h.nombre}" a ${h.distancia_metros}m (${h.rumbo_cardinal}) — ${h.panos_25m} paños de 25m`
    );
  }
  riesgos_hazmat.forEach((hz) => {
    advertencias_tacticas.push(
      `⚠️ HAZMAT "${hz.nombre}" a ${hz.distancia_metros}m (${hz.nivel_riesgo})`
    );
  });

  return {
    offline_computed: true,
    centro: { latitud: lat, longitud: lon },
    hidrantes_cercanos,
    riesgos_hazmat,
    centros_salud,
    cuarteles_cercanos,
    advertencias_tacticas,
  };
}
