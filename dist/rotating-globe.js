const canvas = document.querySelector("#hero-globe");
const d3 = window.d3;

if (canvas && d3) {
  const context = canvas.getContext("2d", { alpha: true });
  const rotation = [0, 0];
  const projection = d3.geoOrthographic().clipAngle(90);
  let path;
  let width = 0;
  let height = 0;
  let radius = 0;
  let landFeatures = [];
  let landDots = [];
  let frame = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function pointInPolygon([x, y], polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function pointInFeature(point, feature) {
    const geometry = feature.geometry;
    const polygons = geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    return polygons.some((polygon) => {
      if (!pointInPolygon(point, polygon[0])) return false;
      return !polygon.slice(1).some((hole) => pointInPolygon(point, hole));
    });
  }

  function dotsForFeature(feature) {
    const dots = [];
    const [[minLng, minLat], [maxLng, maxLat]] = d3.geoBounds(feature);
    const step = 1.45;
    for (let lng = minLng; lng <= maxLng; lng += step) {
      for (let lat = minLat; lat <= maxLat; lat += step) {
        if (pointInFeature([lng, lat], feature)) dots.push([lng, lat]);
      }
    }
    return dots;
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    width = bounds.width;
    height = bounds.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    radius = Math.min(width, height) * 0.45;
    projection.scale(radius).translate([width / 2, height / 2]).rotate(rotation);
    path = d3.geoPath().projection(projection).context(context);
    render();
  }

  function render() {
    if (!path || !width || !height) return;
    context.clearRect(0, 0, width, height);
    context.beginPath();
    context.arc(width / 2, height / 2, radius, 0, 2 * Math.PI);
    context.fillStyle = "#1976d2";
    context.fill();
    context.strokeStyle = "#0f4d91";
    context.lineWidth = 1.2;
    context.stroke();

    context.beginPath();
    path(d3.geoGraticule()());
    context.strokeStyle = "rgba(226, 243, 255, .78)";
    context.lineWidth = 0.65;
    context.stroke();

    if (!landFeatures.length) return;
    context.beginPath();
    landFeatures.forEach((feature) => path(feature));
    context.strokeStyle = "rgba(10, 93, 40, .96)";
    context.lineWidth = 0.7;
    context.stroke();

    context.fillStyle = "#22c55e";
    for (const [lng, lat] of landDots) {
      const point = projection([lng, lat]);
      if (!point) continue;
      context.beginPath();
      context.arc(point[0], point[1], 0.9, 0, 2 * Math.PI);
      context.fill();
    }
  }

  function animate() {
    rotation[0] += 0.085;
    projection.rotate(rotation);
    render();
    frame = window.requestAnimationFrame(animate);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  window.addEventListener("resize", resize, { passive: true });

  fetch("/data/world-land.json", { cache: "force-cache" })
    .then((response) => {
      if (!response.ok) throw new Error("World map data unavailable");
      return response.json();
    })
    .then((world) => {
      landFeatures = world.features || [];
      landDots = landFeatures.flatMap(dotsForFeature);
      resize();
      if (!reducedMotion) frame = window.requestAnimationFrame(animate);
    })
    .catch(() => {
      if (!reducedMotion) frame = window.requestAnimationFrame(animate);
    });

  window.addEventListener("pagehide", () => {
    window.cancelAnimationFrame(frame);
    resizeObserver.disconnect();
  }, { once: true });
}
