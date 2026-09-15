"use strict";

class FlyInWebApp {
  constructor(payload) {
    this.graph = payload.graph;
    this.simulation = payload.simulation;
    this.zones = new Map(this.graph.zones.map((zone) => [zone.name, zone]));
    this.coordinates = new Map();
    this.edgeElements = new Map();
    this.nodeElements = new Map();
    this.droneElements = new Map();
    this.currentTurn = 0;
    this.positions = new Map();
    this.transits = new Map();
    this.delivered = new Set();
    this.lastTransitions = [];
    this.playing = false;
    this.animating = false;
    this.selectedZone = this.graph.start;
    this.svg = document.querySelector("#network");
    this.elements = {
      turn: document.querySelector("#turn-stat"),
      active: document.querySelector("#active-stat"),
      delivered: document.querySelector("#delivered-stat"),
      summary: document.querySelector("#map-summary"),
      timeline: document.querySelector("#timeline"),
      timelineTurn: document.querySelector("#timeline-turn"),
      movements: document.querySelector("#movement-list"),
      transits: document.querySelector("#transit-list"),
      zoneDetails: document.querySelector("#zone-details"),
      play: document.querySelector("#play"),
      previous: document.querySelector("#previous"),
      next: document.querySelector("#next"),
      reset: document.querySelector("#reset"),
      speed: document.querySelector("#speed"),
      status: document.querySelector("#mission-status"),
    };
  }

  start() {
    this.createGraph();
    this.createDrones();
    this.bindControls();
    this.resetState();
    this.render(false);
  }

  createGraph() {
    this.svg.setAttribute("viewBox", "0 0 1000 650");
    this.svg.innerHTML = `
      <defs>
        <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#193047" stroke-width="1" opacity=".45"/>
        </pattern>
        <radialGradient id="radarGlow">
          <stop offset="0" stop-color="#173654" stop-opacity=".62"/>
          <stop offset="1" stop-color="#07101d" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1000" height="650" fill="url(#grid)"/>
      <circle cx="500" cy="325" r="310" fill="url(#radarGlow)"/>
      <g id="edges"></g><g id="nodes"></g><g id="drones"></g>
    `;
    this.edgeLayer = this.svg.querySelector("#edges");
    this.nodeLayer = this.svg.querySelector("#nodes");
    this.droneLayer = this.svg.querySelector("#drones");
    this.calculateCoordinates();
    this.graph.connections.forEach((connection) => this.createEdge(connection));
    this.graph.zones.forEach((zone) => this.createNode(zone));
    this.elements.summary.textContent = `${this.graph.zones.length} ZONAS · ${this.graph.connections.length} ENLACES`;
  }

  calculateCoordinates() {
    const xs = this.graph.zones.map((zone) => zone.x);
    const ys = this.graph.zones.map((zone) => zone.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const usableWidth = 840;
    const usableHeight = 500;
    const scale = Math.min(usableWidth / Math.max(1, spanX), usableHeight / Math.max(1, spanY));
    const originX = (1000 - spanX * scale) / 2;
    const originY = (650 - spanY * scale) / 2;
    this.graph.zones.forEach((zone) => {
      const x = originX + (zone.x - minX) * scale;
      const y = originY + (maxY - zone.y) * scale;
      this.coordinates.set(zone.name, {x, y});
    });
  }

  edgeKey(first, second) {
    return [first, second].sort().join("::");
  }

  createEdge(connection) {
    const first = this.coordinates.get(connection.first);
    const second = this.coordinates.get(connection.second);
    const group = this.svgElement("g");
    const line = this.svgElement("line");
    line.classList.add("edge");
    line.setAttribute("x1", first.x);
    line.setAttribute("y1", first.y);
    line.setAttribute("x2", second.x);
    line.setAttribute("y2", second.y);
    group.append(line);
    if (connection.capacity > 1) {
      const label = this.svgElement("text");
      label.classList.add("edge-capacity");
      label.setAttribute("x", (first.x + second.x) / 2);
      label.setAttribute("y", (first.y + second.y) / 2 - 7);
      label.textContent = `×${connection.capacity}`;
      group.append(label);
    }
    this.edgeLayer.append(group);
    this.edgeElements.set(this.edgeKey(connection.first, connection.second), line);
  }

  createNode(zone) {
    const point = this.coordinates.get(zone.name);
    const group = this.svgElement("g");
    group.classList.add("zone", zone.type);
    if (zone.name === this.graph.start) group.classList.add("start");
    if (zone.name === this.graph.end) group.classList.add("end");
    group.setAttribute("transform", `translate(${point.x} ${point.y})`);
    group.setAttribute("tabindex", "0");
    group.setAttribute("role", "button");
    group.setAttribute("aria-label", `Zona ${zone.name}`);

    const halo = this.svgElement("circle");
    halo.classList.add("halo");
    halo.setAttribute("r", "33");
    const core = this.svgElement("circle");
    core.classList.add("zone-core");
    core.setAttribute("r", "27");
    const accent = this.svgElement("circle");
    accent.classList.add("metadata-color");
    accent.setAttribute("r", "31");
    accent.setAttribute("stroke", this.colorValue(zone.color));
    const symbol = this.svgElement("text");
    symbol.classList.add("zone-symbol");
    symbol.setAttribute("y", "-3");
    symbol.textContent = this.zoneSymbol(zone);
    const capacity = this.svgElement("text");
    capacity.classList.add("zone-capacity");
    capacity.setAttribute("y", "13");
    const label = this.svgElement("text");
    label.classList.add("zone-name");
    label.setAttribute("y", "46");
    label.textContent = zone.name;
    group.append(halo, core, accent, symbol, capacity, label);
    group.addEventListener("click", () => this.selectZone(zone.name));
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") this.selectZone(zone.name);
    });
    this.nodeLayer.append(group);
    this.nodeElements.set(zone.name, {group, capacity});
  }

  createDrones() {
    for (let id = 1; id <= this.graph.droneCount; id += 1) {
      const group = this.svgElement("g");
      group.classList.add("drone-marker");
      const circle = this.svgElement("circle");
      circle.setAttribute("r", "11");
      const label = this.svgElement("text");
      label.textContent = `D${id}`;
      group.append(circle, label);
      this.droneLayer.append(group);
      this.droneElements.set(id, group);
    }
  }

  bindControls() {
    this.elements.play.addEventListener("click", () => this.togglePlay());
    this.elements.next.addEventListener("click", () => this.stepForward());
    this.elements.previous.addEventListener("click", () => this.goToTurn(this.currentTurn - 1));
    this.elements.reset.addEventListener("click", () => this.goToTurn(0));
    this.elements.timeline.max = this.simulation.turnCount;
    this.elements.timeline.addEventListener("input", (event) => this.goToTurn(Number(event.target.value)));
    document.addEventListener("keydown", (event) => {
      if (["INPUT", "SELECT"].includes(event.target.tagName)) return;
      if (event.code === "Space") {
        event.preventDefault();
        this.togglePlay();
      } else if (event.key === "ArrowRight") {
        this.stepForward();
      } else if (event.key === "ArrowLeft") {
        this.goToTurn(this.currentTurn - 1);
      }
    });
  }

  resetState() {
    this.positions = new Map();
    for (let id = 1; id <= this.graph.droneCount; id += 1) this.positions.set(id, this.graph.start);
    this.transits = new Map();
    this.delivered = new Set();
    this.currentTurn = 0;
    this.lastTransitions = [];
  }

  processTurn(turnIndex) {
    const transitions = [];
    for (const movement of this.simulation.turns[turnIndex]) {
      const id = movement.droneId;
      if (movement.inTransit) {
        const source = this.positions.get(id);
        const destination = movement.destination.split("-")[1];
        this.positions.delete(id);
        this.transits.set(id, {source, destination});
        transitions.push({id, source, destination, inTransit: true});
      } else {
        const transit = this.transits.get(id);
        const source = transit ? transit.source : this.positions.get(id);
        this.transits.delete(id);
        this.positions.set(id, movement.destination);
        if (movement.destination === this.graph.end) this.delivered.add(id);
        transitions.push({id, source, destination: movement.destination, inTransit: false});
      }
    }
    this.lastTransitions = transitions;
  }

  async stepForward() {
    if (this.animating || this.currentTurn >= this.simulation.turnCount) return;
    this.animating = true;
    this.processTurn(this.currentTurn);
    this.currentTurn += 1;
    this.render(true);
    await this.wait(this.speedDuration());
    this.animating = false;
  }

  async togglePlay() {
    if (this.playing) {
      this.pause();
      return;
    }
    if (this.currentTurn >= this.simulation.turnCount) this.goToTurn(0);
    this.playing = true;
    this.elements.play.textContent = "Ⅱ";
    while (this.playing && this.currentTurn < this.simulation.turnCount) {
      await this.stepForward();
      if (this.playing) await this.wait(90);
    }
    this.pause();
  }

  pause() {
    this.playing = false;
    this.elements.play.textContent = "▶";
  }

  goToTurn(target) {
    this.pause();
    const safeTarget = Math.max(0, Math.min(this.simulation.turnCount, target));
    this.svg.classList.add("instant");
    this.resetState();
    for (let index = 0; index < safeTarget; index += 1) {
      this.processTurn(index);
      this.currentTurn += 1;
    }
    this.render(false);
    requestAnimationFrame(() => this.svg.classList.remove("instant"));
  }

  render(animate) {
    this.svg.classList.remove("speed-1200", "speed-700", "speed-350", "speed-150");
    if (animate) this.svg.classList.add(`speed-${this.speedDuration()}`);
    this.layoutDrones();
    this.updateEdges();
    this.updateNodes();
    this.updatePanels();
  }

  layoutDrones() {
    const groups = new Map();
    for (let id = 1; id <= this.graph.droneCount; id += 1) {
      let key;
      let center;
      if (this.transits.has(id)) {
        const transit = this.transits.get(id);
        const first = this.coordinates.get(transit.source);
        const second = this.coordinates.get(transit.destination);
        key = `transit:${this.edgeKey(transit.source, transit.destination)}`;
        center = {x: (first.x + second.x) / 2, y: (first.y + second.y) / 2};
      } else {
        const zone = this.positions.get(id);
        key = `zone:${zone}`;
        center = this.coordinates.get(zone);
      }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({id, center});
    }
    for (const members of groups.values()) {
      members.forEach((member, index) => {
        const offset = this.clusterOffset(index, members.length);
        const element = this.droneElements.get(member.id);
        element.setAttribute("transform", `translate(${member.center.x + offset.x} ${member.center.y + offset.y})`);
        element.classList.toggle("in-transit", this.transits.has(member.id));
        element.classList.toggle("delivered", this.delivered.has(member.id));
      });
    }
  }

  clusterOffset(index, total) {
    if (total === 1) return {x: 0, y: 0};
    const columns = Math.min(6, Math.ceil(Math.sqrt(total)));
    const row = Math.floor(index / columns);
    const column = index % columns;
    const rows = Math.ceil(total / columns);
    return {x: (column - (columns - 1) / 2) * 19, y: (row - (rows - 1) / 2) * 19};
  }

  updateEdges() {
    this.edgeElements.forEach((element) => element.classList.remove("active"));
    this.lastTransitions.forEach((transition) => {
      const edge = this.edgeElements.get(this.edgeKey(transition.source, transition.destination));
      if (edge) edge.classList.add("active");
    });
  }

  updateNodes() {
    const occupancy = this.occupancy();
    this.graph.zones.forEach((zone) => {
      const elements = this.nodeElements.get(zone.name);
      const count = occupancy.get(zone.name)?.length || 0;
      const unlimited = zone.name === this.graph.start || zone.name === this.graph.end;
      elements.capacity.textContent = unlimited ? `${count}/∞` : `${count}/${zone.capacity}`;
      elements.group.classList.toggle("full", !unlimited && count >= zone.capacity);
      elements.group.classList.toggle("selected", zone.name === this.selectedZone);
    });
  }

  updatePanels() {
    const total = this.simulation.turnCount;
    this.elements.turn.textContent = `${String(this.currentTurn).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
    this.elements.active.textContent = this.graph.droneCount - this.delivered.size;
    this.elements.delivered.textContent = this.delivered.size;
    this.elements.timeline.value = this.currentTurn;
    this.elements.timelineTurn.textContent = `TURNO ${this.currentTurn}`;
    this.elements.previous.disabled = this.currentTurn === 0;
    this.elements.next.disabled = this.currentTurn === total;

    const movements = this.currentTurn === 0 ? [] : this.simulation.turns[this.currentTurn - 1];
    this.elements.movements.classList.toggle("empty", movements.length === 0);
    this.elements.movements.innerHTML = movements.length
      ? movements.map((movement) => `<span class="movement-token">D${movement.droneId}-${this.escape(movement.destination)}</span>`).join("")
      : "Esperando el primer turno";

    const transits = [...this.transits.entries()];
    this.elements.transits.classList.toggle("empty", transits.length === 0);
    this.elements.transits.innerHTML = transits.length
      ? transits.map(([id, transit]) => `<div class="transit-item"><strong>D${id}</strong><span>${this.escape(transit.source)} ⇢ ${this.escape(transit.destination)}</span></div>`).join("")
      : "Ningún dron en vuelo restringido";

    if (this.currentTurn === total) {
      this.elements.status.textContent = "MISIÓN COMPLETADA";
      this.elements.status.classList.add("complete");
    } else if (this.playing) {
      this.elements.status.textContent = "SIMULACIÓN EN CURSO";
      this.elements.status.classList.remove("complete");
    } else {
      this.elements.status.textContent = this.currentTurn ? "SIMULACIÓN EN PAUSA" : "PREPARADO PARA DESPEGUE";
      this.elements.status.classList.remove("complete");
    }
    this.renderZoneDetails();
  }

  selectZone(name) {
    this.selectedZone = name;
    this.updateNodes();
    this.renderZoneDetails();
  }

  renderZoneDetails() {
    const zone = this.zones.get(this.selectedZone);
    const drones = this.occupancy().get(zone.name) || [];
    const capacity = [this.graph.start, this.graph.end].includes(zone.name) ? "Ilimitada" : zone.capacity;
    this.elements.zoneDetails.classList.remove("empty");
    this.elements.zoneDetails.innerHTML = `<dl>
      <div><dt>NOMBRE</dt><dd>${this.escape(zone.name)}</dd></div>
      <div><dt>TIPO</dt><dd>${this.typeLabel(zone.type)}</dd></div>
      <div><dt>COORDENADAS</dt><dd>${zone.x}, ${zone.y}</dd></div>
      <div><dt>CAPACIDAD</dt><dd>${drones.length} / ${capacity}</dd></div>
      <div><dt>COLOR</dt><dd>${this.escape(zone.color || "sin color")}</dd></div>
      <div><dt>DRONES</dt><dd>${drones.length ? drones.map((id) => `D${id}`).join(", ") : "—"}</dd></div>
    </dl>`;
  }

  occupancy() {
    const result = new Map();
    this.positions.forEach((zone, id) => {
      if (!result.has(zone)) result.set(zone, []);
      result.get(zone).push(id);
    });
    return result;
  }

  speedDuration() {
    return Number(this.elements.speed.value);
  }

  zoneSymbol(zone) {
    if (zone.name === this.graph.start) return "S";
    if (zone.name === this.graph.end) return "E";
    return {normal: "·", priority: "★", restricted: "!", blocked: "×"}[zone.type];
  }

  typeLabel(type) {
    return {normal: "Normal", priority: "Prioritaria", restricted: "Restringida", blocked: "Bloqueada"}[type];
  }

  colorValue(color) {
    const palette = {
      black: "#4d5e70", red: "#ff5e78", green: "#5cff9d", yellow: "#ffe066",
      blue: "#5aa9ff", gray: "#8a9bad", grey: "#8a9bad", orange: "#ffad42",
      purple: "#bb8cff", magenta: "#ed72ff", cyan: "#43e8ff", white: "#ffffff",
      brown: "#ba7a4a", lime: "#9cff57", gold: "#ffd45e", violet: "#bb8cff",
      crimson: "#ff4269", maroon: "#a94b64", darkred: "#c44457", rainbow: "#ed72ff",
    };
    return palette[String(color).toLowerCase()] || "#7089a3";
  }

  svgElement(name) {
    return document.createElementNS("http://www.w3.org/2000/svg", name);
  }

  wait(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  escape(value) {
    const element = document.createElement("span");
    element.textContent = String(value);
    return element.innerHTML;
  }
}

async function boot() {
  try {
    const response = await fetch("/api/simulation", {cache: "no-store"});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    new FlyInWebApp(payload).start();
  } catch (error) {
    document.body.innerHTML = `<main class="load-error"><h1>No se pudo cargar la simulación</h1><p>${String(error)}</p></main>`;
  }
}

boot();
