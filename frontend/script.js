"use strict";

const API = "http://localhost:8080";

const NODE_COLOURS = {
  house: "#3b82f6",
  shop: "#f59e0b",
  school: "#10b981",
  hospital: "#ef4444",
  gym: "#8b5cf6",
  depot: "#ea580c",
  city: "#0891b2",
};
const ROUTE_COLOUR = "#dc2626";
const SELECTED_COLOUR = "#7c3aed";
const START_COLOUR = "#059669";
const EDGE_COLOUR = "#d1d5db";

const R_NORMAL = 11;
const R_ONROUTE = 13;
const R_SELECTED = 14;
const R_START = 15;

const UNIT_TO_KM = 0.05;
function toKm(units) {
  return (units * UNIT_TO_KM).toFixed(2) + " km";
}

const state = {
  delivery: {
    graph: null, routePath: [], selectedNodes: new Set(),
    startNode: null, zoom: 1.0, offsetX: 0, offsetY: 0,
    canvas: null, ctx: null, mode: "delivery",
  },
  transport: {
    graph: null, routePath: [], selectedNodes: new Set(),
    startNode: null, zoom: 1.0, offsetX: 0, offsetY: 0,
    canvas: null, ctx: null, mode: "transport",
  }
};

window.addEventListener("DOMContentLoaded", () => {
  state.delivery.canvas = document.getElementById("canvas-delivery");
  state.delivery.ctx = state.delivery.canvas.getContext("2d");
  state.transport.canvas = document.getElementById("canvas-transport");
  state.transport.ctx = state.transport.canvas.getContext("2d");

  state.delivery.canvas.addEventListener("click", e => onCanvasClick(e, state.delivery));
  state.transport.canvas.addEventListener("click", e => onCanvasClick(e, state.transport));

  state.delivery.canvas.addEventListener("wheel",
    e => { e.preventDefault(); onWheelZoom(e, "delivery"); }, { passive: false });
  state.transport.canvas.addEventListener("wheel",
    e => { e.preventDefault(); onWheelZoom(e, "transport"); }, { passive: false });

  loadMap("delivery");
  loadMap("transport");
  checkServer();
});

async function checkServer() {
  const dot = document.getElementById("status-dot");
  const text = document.getElementById("status-text");
  try {
    await fetch(API + "/health");
    dot.className = "status-dot online";
    text.textContent = "Server online";
  } catch {
    dot.className = "status-dot offline";
    text.textContent = "Server offline";
    showToast("Cannot connect to backend. Is the Java server running?", true);
  }
}

async function loadMap(mode) {
  const url = mode === "delivery"
    ? API + "/api/delivery/map"
    : API + "/api/transport/map";
  try {
    const res = await fetch(url);
    const data = await res.json();
    const s = state[mode];
    s.graph = data;
    s.graph.nodeMap = {};
    data.nodes.forEach(n => { s.graph.nodeMap[n.id] = n; });
    renderMap(s);
    buildNodeList(mode);
    showToast((mode === "delivery" ? "Delivery" : "Transport") +
      " map loaded — " + data.nodes.length + " nodes");
  } catch (err) {
    showToast("Failed to load " + mode + " map", true);
  }
}

function renderMap(s) {
  if (!s.graph) return;
  const ctx = s.ctx;
  const W = s.canvas.width;
  const H = s.canvas.height;

  ctx.save();
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#e9ebee";
  ctx.lineWidth = 0.5;
  for (let x = 0; x < W; x += 50) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 50) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  ctx.translate(s.offsetX, s.offsetY);
  ctx.scale(s.zoom, s.zoom);

  const routeSet = buildRouteEdgeSet(s.routePath);

  s.graph.edges.forEach(e => {
    const u = s.graph.nodeMap[e.from];
    const v = s.graph.nodeMap[e.to];
    if (!u || !v) return;
    const isRoute = routeSet.has(edgeKey(e.from, e.to));

    ctx.beginPath();
    ctx.moveTo(u.x, u.y);
    ctx.lineTo(v.x, v.y);
    ctx.setLineDash([]);

    if (isRoute) {
      ctx.strokeStyle = ROUTE_COLOUR;
      ctx.lineWidth = 5;
      ctx.shadowColor = "rgba(220,38,38,0.5)";
      ctx.shadowBlur = 12;
    } else {
      ctx.strokeStyle = EDGE_COLOUR;
      ctx.lineWidth = 1.2;
      ctx.shadowBlur = 0;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (isRoute) {
      const mx = (u.x + v.x) / 2;
      const my = (u.y + v.y) / 2;
      const label = toKm(e.weight);
      ctx.font = "bold 10px 'DM Mono', monospace";
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "#fff";
      roundRect(ctx, mx - tw/2 - 5, my - 8, tw + 10, 15, 4);
      ctx.fill();
      ctx.strokeStyle = ROUTE_COLOUR;
      ctx.lineWidth = 1;
      roundRect(ctx, mx - tw/2 - 5, my - 8, tw + 10, 15, 4);
      ctx.stroke();
      ctx.fillStyle = ROUTE_COLOUR;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, mx, my);
    }
  });

  ctx.setLineDash([]);

  if (s.routePath.length > 1) {
    for (let i = 0; i < s.routePath.length - 1; i++) {
      const u = s.graph.nodeMap[s.routePath[i]];
      const v = s.graph.nodeMap[s.routePath[i + 1]];
      if (u && v) drawArrow(ctx, u.x, u.y, v.x, v.y, ROUTE_COLOUR);
    }
  }

  s.graph.nodes.forEach(n => {
    drawNode(ctx, n,
      n.id === s.startNode,
      s.selectedNodes.has(n.id),
      s.routePath.includes(n.id)
    );
  });

  ctx.restore();
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");

  if (!toast) return;

  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");

  setTimeout(() => {
    toast.classList.remove("show");
  }, 2500);
}

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function buildRouteEdgeSet(path) {
  const set = new Set();

  for (let i = 0; i < path.length - 1; i++) {
    set.add(edgeKey(path[i], path[i + 1]));
  }

  return set;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawArrow(ctx, x1, y1, x2, y2, colour) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const length = 9;

  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  ctx.save();

  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.lineTo(
    mx - length * Math.cos(angle - Math.PI / 6),
    my - length * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    mx - length * Math.cos(angle + Math.PI / 6),
    my - length * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawNode(ctx, n, isStart, isSelected, isOnRoute) {
  let radius = R_NORMAL;
  let colour = NODE_COLOURS[n.type] || "#64748b";

  if (isOnRoute) radius = R_ONROUTE;
  if (isSelected) radius = R_SELECTED;
  if (isStart) {
    radius = R_START;
    colour = START_COLOUR;
  }

  ctx.save();

  ctx.beginPath();
  ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);

  ctx.fillStyle = colour;
  ctx.fill();

  ctx.lineWidth = isStart || isSelected ? 3 : 1.5;
  ctx.strokeStyle = isStart
    ? START_COLOUR
    : isSelected
      ? SELECTED_COLOUR
      : "#ffffff";

  ctx.stroke();

  ctx.font = "bold 10px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(n.id, n.x, n.y);

  ctx.font = "10px Arial";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#334155";
  ctx.fillText(n.label, n.x + radius + 4, n.y - 5);

  ctx.restore();
}

function onCanvasClick(e, s) {
  if (!s.graph) return;

  const rect = s.canvas.getBoundingClientRect();

  const x =
    (e.clientX - rect.left - s.offsetX) / s.zoom;

  const y =
    (e.clientY - rect.top - s.offsetY) / s.zoom;

  let clicked = null;
  let minDist = Infinity;

  for (const n of s.graph.nodes) {
    const dx = x - n.x;
    const dy = y - n.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < R_SELECTED + 5 && dist < minDist) {
      minDist = dist;
      clicked = n;
    }
  }

  if (!clicked) return;

  if (!s.startNode) {
    s.startNode = clicked.id;
  } else {
    s.selectedNodes.add(clicked.id);
  }

  renderMap(s);
}

function onWheelZoom(e, mode) {
  const s = state[mode];

  if (!s.graph) return;

  if (e.deltaY < 0) {
    s.zoom = Math.min(s.zoom * 1.1, 3);
  } else {
    s.zoom = Math.max(s.zoom / 1.1, 0.5);
  }

  renderMap(s);
}

function buildNodeList(mode) {
  const s = state[mode];

  if (!s.graph) return;

  const prefix = mode === "delivery" ? "d" : "t";
  const list = document.getElementById(prefix + "-node-list");

  if (!list) return;

  list.innerHTML = "";

  s.graph.nodes.forEach(n => {
    const item = document.createElement("div");

    item.className = "node-item";

    item.innerHTML = `
      <span class="legend-dot" style="background:${NODE_COLOURS[n.type] || "#64748b"}"></span>
      <strong>${n.id}</strong>
      <span>${n.label}</span>
    `;

    item.onclick = () => {
      if (!s.startNode) {
        s.startNode = n.id;
      } else {
        s.selectedNodes.add(n.id);
      }

      renderMap(s);
    };

    list.appendChild(item);
  });
}

function filterNodes(prefix) {
  const mode = prefix === "d" ? "delivery" : "transport";
  const s = state[mode];

  if (!s.graph) return;

  const search = document
    .getElementById(prefix + "-search")
    .value
    .toLowerCase();

  const list = document.getElementById(prefix + "-node-list");

  list.innerHTML = "";

  s.graph.nodes
    .filter(n =>
      String(n.id).includes(search) ||
      n.label.toLowerCase().includes(search)
    )
    .forEach(n => {
      const item = document.createElement("div");

      item.className = "node-item";

      item.innerHTML = `
        <span class="legend-dot" style="background:${NODE_COLOURS[n.type] || "#64748b"}"></span>
        <strong>${n.id}</strong>
        <span>${n.label}</span>
      `;

      item.onclick = () => {
        if (!s.startNode) {
          s.startNode = n.id;
        } else {
          s.selectedNodes.add(n.id);
        }

        renderMap(s);
      };

      list.appendChild(item);
    });
}

function zoomIn(mode) {
  const s = state[mode];
  s.zoom = Math.min(s.zoom * 1.2, 3);
  renderMap(s);
}

function zoomOut(mode) {
  const s = state[mode];
  s.zoom = Math.max(s.zoom / 1.2, 0.5);
  renderMap(s);
}

function resetZoom(mode) {
  const s = state[mode];

  s.zoom = 1;
  s.offsetX = 0;
  s.offsetY = 0;

  renderMap(s);
}

async function computeDelivery() {
  const start = parseInt(document.getElementById("d-start").value);
  const stopsText = document.getElementById("d-stops").value.trim();

  if (!start) {
    showToast("Please enter a start node", true);
    return;
  }

  const stops = stopsText
    .split(",")
    .map(x => parseInt(x.trim()))
    .filter(x => !isNaN(x));

  if (stops.length === 0) {
    showToast("Please enter at least one delivery stop", true);
    return;
  }

  try {
    const res = await fetch(API + "/api/delivery/route", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        start: start,
        stops: stops
      })
    });

    if (!res.ok) {
      throw new Error("Route API returned " + res.status);
    }

    const data = await res.json();

    const s = state.delivery;

    s.startNode = data.start;
    s.routePath = data.fullPath || [];

    renderMap(s);

    document.getElementById("d-result").style.display = "block";
    document.getElementById("d-res-start").textContent = data.start;
    document.getElementById("d-res-order").textContent =
      (data.visitOrder || []).join(" → ");
    document.getElementById("d-res-dist").textContent =
      toKm(data.totalDist || 0);
    document.getElementById("d-res-path").textContent =
      (data.fullPath || []).join(" → ");

    showToast("Delivery route calculated successfully");

  } catch (err) {
    console.error(err);
    showToast("Failed to calculate delivery route", true);
  }
}

function switchMode(mode) {
  const deliverySection = document.getElementById("section-delivery");
  const transportSection = document.getElementById("section-transport");

  const deliveryTab = document.getElementById("tab-delivery");
  const transportTab = document.getElementById("tab-transport");

  if (mode === "delivery") {
    deliverySection.style.display = "flex";
    transportSection.style.display = "none";

    deliveryTab.classList.add("active");
    transportTab.classList.remove("active");

    if (state.delivery.graph) {
      renderMap(state.delivery);
    }

  } else if (mode === "transport") {
    deliverySection.style.display = "none";
    transportSection.style.display = "flex";

    deliveryTab.classList.remove("active");
    transportTab.classList.add("active");

    if (state.transport.graph) {
      renderMap(state.transport);
    }
  }
}

async function computeTransport() {
  const depot = parseInt(document.getElementById("t-start").value);
  const citiesText = document.getElementById("t-stops").value.trim();

  if (!depot) {
    showToast("Please enter a depot", true);
    return;
  }
  if (depot < 1 || depot > 5) {
  showToast("Depot must be between 1 and 5", true);
  return;
}

  const cities = citiesText
    .split(",")
    .map(x => parseInt(x.trim()))
    .filter(x => !isNaN(x));

  if (cities.length === 0) {
    showToast("Please enter at least one destination city", true);
    return;
  }
  if (cities.some(city => city < 6 || city > 20)) {
  showToast("Cities must be between 6 and 20", true);
  return;
}

  try {
    const res = await fetch(API + "/api/transport/route", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        start: depot,
        stops: cities
      })
    });

    if (!res.ok) {
      throw new Error("Route API returned " + res.status);
    }

    const data = await res.json();

    const s = state.transport;

    s.startNode = data.start;
    s.routePath = data.fullPath || [];

    renderMap(s);

    document.getElementById("t-result").style.display = "block";
    document.getElementById("t-res-start").textContent = data.start;
    document.getElementById("t-res-order").textContent =
      (data.visitOrder || []).join(" → ");
    document.getElementById("t-res-dist").textContent =
      toKm(data.totalDist || 0);
    document.getElementById("t-res-path").textContent =
      (data.fullPath || []).join(" → ");

    showToast("Transport route calculated successfully");

  } catch (err) {
    console.error(err);
    showToast("Failed to calculate transport route", true);
  }
}