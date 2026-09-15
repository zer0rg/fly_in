"use strict";

class FlyInWebApp {
  /** Geometry of the map in world units plus the zoom envelope. */
  static LAYOUT = {
    nodeRadius: 27,
    minSpacing: 104,
    margin: 90,
    maxWorldSize: 14000,
    maxFitScale: 1.15,
    minScale: 0.12,
    maxScale: 3.2,
    labelScale: 0.68,
    capacityScale: 0.52,
    clusterHeight: 36,
    clusterRadii: [11, 9, 7.5, 6, 5, 4, 3],
  };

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
    this.world = {width: 1000, height: 650, unit: 1};
    this.stage = {width: 1000, height: 650};
    this.view = {k: 1, x: 0, y: 0};
    this.scaleFloor = FlyInWebApp.LAYOUT.minScale;
    this.userAdjusted = false;
    this.pointers = new Map();
    this.dragged = false;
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
      zoomIn: document.querySelector("#zoom-in"),
      zoomOut: document.querySelector("#zoom-out"),
      zoomFit: document.querySelector("#zoom-fit"),
      zoomLevel: document.querySelector("#zoom-level"),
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
      <rect id="backdrop" width="1000" height="650" fill="url(#grid)"/>
      <circle id="radar" cx="500" cy="325" r="310" fill="url(#radarGlow)"/>
      <g id="viewport"><g id="edges"></g><g id="nodes"></g><g id="drones"></g></g>
    `;
    this.backdrop = this.svg.querySelector("#backdrop");
    this.radar = this.svg.querySelector("#radar");
    this.viewport = this.svg.querySelector("#viewport");
    this.edgeLayer = this.svg.querySelector("#edges");
    this.nodeLayer = this.svg.querySelector("#nodes");
    this.droneLayer = this.svg.querySelector("#drones");
    this.calculateCoordinates();
    this.graph.connections.forEach((connection) => this.createEdge(connection));
    this.graph.zones.forEach((zone) => this.createNode(zone));
    this.elements.summary.textContent = `${this.graph.zones.length} ZONAS · ${this.graph.connections.length} ENLACES`;
    this.setupViewport();
  }

  calculateCoordinates() {
    const xs = this.graph.zones.map((zone) => zone.x);
    const ys = this.graph.zones.map((zone) => zone.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 0);
    const spanY = Math.max(maxY - minY, 0);
    const unit = this.layoutUnit(spanX, spanY);
    const margin = FlyInWebApp.LAYOUT.margin;
    this.world = {
      width: spanX * unit + margin * 2,
      height: spanY * unit + margin * 2,
      unit,
    };
    const buckets = new Map();
    this.graph.zones.forEach((zone) => {
      const key = `${zone.x}|${zone.y}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(zone);
    });
    buckets.forEach((zones) => {
      const spread = this.overlapSpread(zones.length, unit);
      zones.forEach((zone, index) => {
        const offset = spread[index];
        this.coordinates.set(zone.name, {
          x: margin + (zone.x - minX) * unit + offset.x,
          y: margin + (maxY - zone.y) * unit + offset.y,
        });
      });
    });
  }

  /** Pixels per map unit so the closest pair of zones never overlaps. */
  layoutUnit(spanX, spanY) {
    const {minSpacing, maxWorldSize} = FlyInWebApp.LAYOUT;
    const gap = this.smallestGap();
    let unit = minSpacing / gap;
    const largestSpan = Math.max(spanX, spanY);
    if (largestSpan > 0) unit = Math.min(unit, maxWorldSize / largestSpan);
    return Math.max(unit, 1);
  }

  /** Smallest distance between two distinct zone coordinates, in map units. */
  smallestGap() {
    const points = [...new Set(this.graph.zones.map((zone) => `${zone.x}|${zone.y}`))]
      .map((key) => key.split("|").map(Number));
    let smallest = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const dx = points[i][0] - points[j][0];
        const dy = points[i][1] - points[j][1];
        const distance = Math.hypot(dx, dy);
        if (distance > 0 && distance < smallest) smallest = distance;
      }
    }
    return Number.isFinite(smallest) ? smallest : 1;
  }

  /** Fan out zones that share the exact same map coordinate. */
  overlapSpread(total, unit) {
    if (total === 1) return [{x: 0, y: 0}];
    const radius = Math.min(unit * 0.34, FlyInWebApp.LAYOUT.nodeRadius * 1.5);
    return Array.from({length: total}, (_unused, index) => {
      const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
      return {x: Math.cos(angle) * radius, y: Math.sin(angle) * radius};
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
    line.setAttribute("vector-effect", "non-scaling-stroke");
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
    label.setAttribute("y", "52");
    label.textContent = this.shortName(zone.name);
    const title = this.svgElement("title");
    title.textContent = zone.name;
    group.append(halo, core, accent, symbol, capacity, label, title);
    group.addEventListener("click", () => {
      if (this.dragged) return;
      this.selectZone(zone.name);
    });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") this.selectZone(zone.name);
    });
    this.nodeLayer.append(group);
    this.nodeElements.set(zone.name, {group, capacity, label});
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
      this.droneElements.set(id, {group, circle, label});
    }
  }

  bindControls() {
    this.elements.play.addEventListener("click", () => this.togglePlay());
    this.elements.next.addEventListener("click", () => this.stepForward());
    this.elements.previous.addEventListener("click", () => this.goToTurn(this.currentTurn - 1));
    this.elements.reset.addEventListener("click", () => this.goToTurn(0));
    this.elements.timeline.max = this.simulation.turnCount;
    this.elements.timeline.addEventListener("input", (event) => this.goToTurn(Number(event.target.value)));
    this.elements.zoomIn.addEventListener("click", () => this.zoomByStep(1.35));
    this.elements.zoomOut.addEventListener("click", () => this.zoomByStep(1 / 1.35));
    this.elements.zoomFit.addEventListener("click", () => {
      this.userAdjusted = false;
      this.fitView();
    });
    document.addEventListener("keydown", (event) => {
      if (["INPUT", "SELECT"].includes(event.target.tagName)) return;
      if (event.code === "Space") {
        event.preventDefault();
        this.togglePlay();
      } else if (event.key === "ArrowRight") {
        this.stepForward();
      } else if (event.key === "ArrowLeft") {
        this.goToTurn(this.currentTurn - 1);
      } else if (event.key === "+" || event.key === "=") {
        this.zoomByStep(1.35);
      } else if (event.key === "-" || event.key === "_") {
        this.zoomByStep(1 / 1.35);
      } else if (event.key === "0") {
        this.userAdjusted = false;
        this.fitView();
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
      const slots = this.clusterSlots(members.length);
      members.forEach((member, index) => {
        const slot = slots[index];
        const element = this.droneElements.get(member.id);
        element.group.setAttribute(
          "transform",
          `translate(${member.center.x + slot.x} ${member.center.y + slot.y})`,
        );
        element.circle.setAttribute("r", slot.radius);
        element.circle.style.strokeWidth = `${Math.max(1.3, slot.radius * 0.26)}px`;
        element.label.style.fontSize = `${Math.max(5, slot.radius * 0.78)}px`;
        element.group.classList.toggle("in-transit", this.transits.has(member.id));
        element.group.classList.toggle("delivered", this.delivered.has(member.id));
      });
    }
  }

  /**
   * Place co-located drones on rings around the zone instead of a block that
   * would spill over the neighbouring nodes, shrinking the badges until the
   * whole cluster fits inside the space reserved for a single zone.
   */
  clusterSlots(total) {
    if (total === 1) return [{x: 0, y: 0, radius: 11}];
    const {minSpacing, clusterHeight, clusterRadii} = FlyInWebApp.LAYOUT;
    const horizontal = minSpacing / 2 - 4;
    let slots = [];
    for (const radius of clusterRadii) {
      slots = this.ringSlots(total, radius);
      const wide = Math.max(...slots.map((slot) => Math.abs(slot.x))) + radius;
      const tall = Math.max(...slots.map((slot) => Math.abs(slot.y))) + radius;
      if (wide <= horizontal && tall <= clusterHeight) break;
    }
    return slots;
  }

  /** Elliptical rings: wider than tall, so badges stay clear of the zone name. */
  ringSlots(total, radius) {
    const step = radius * 2 + 2;
    const slots = [];
    let placed = 0;
    let ring = 0;
    while (placed < total) {
      const distance = FlyInWebApp.LAYOUT.nodeRadius + radius - 2 + ring * step;
      const minor = distance * 0.72;
      // Uniform angles crowd at the flat ends of the ellipse, so size the ring
      // from the tightest local spacing rather than the whole perimeter.
      const capacity = Math.max(1, Math.floor((Math.PI * 2 * minor) / step));
      const count = Math.min(capacity, total - placed);
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 + Math.PI;
        slots.push({x: Math.cos(angle) * distance, y: Math.sin(angle) * minor, radius});
      }
      placed += count;
      ring += 1;
    }
    return slots;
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

  setupViewport() {
    this.measureStage();
    this.fitView();
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => this.handleResize()).observe(this.svg);
    } else {
      window.addEventListener("resize", () => this.handleResize());
    }
    this.svg.addEventListener("wheel", (event) => this.handleWheel(event), {passive: false});
    this.svg.addEventListener("pointerdown", (event) => this.handlePointerDown(event));
    window.addEventListener("pointermove", (event) => this.handlePointerMove(event));
    window.addEventListener("pointerup", (event) => this.handlePointerUp(event));
    window.addEventListener("pointercancel", (event) => this.handlePointerUp(event));
    this.svg.addEventListener("dblclick", () => {
      this.userAdjusted = false;
      this.fitView();
    });
  }

  measureStage() {
    const box = this.svg.getBoundingClientRect();
    const width = Math.max(320, Math.round(box.width) || 1000);
    const height = Math.max(320, Math.round(box.height) || 650);
    this.stage = {width, height};
    this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.backdrop.setAttribute("width", width);
    this.backdrop.setAttribute("height", height);
    this.radar.setAttribute("cx", width / 2);
    this.radar.setAttribute("cy", height / 2);
    this.radar.setAttribute("r", Math.max(width, height) * 0.48);
  }

  handleResize() {
    this.measureStage();
    if (this.userAdjusted) this.applyView();
    else this.fitView();
  }

  fitView() {
    const {width, height} = this.stage;
    const scale = Math.min(
      width / this.world.width,
      height / this.world.height,
      FlyInWebApp.LAYOUT.maxFitScale,
    );
    // A graph too large for the stage must still be allowed to zoom out to it.
    this.scaleFloor = Math.min(FlyInWebApp.LAYOUT.minScale, scale * 0.85);
    this.view.k = this.clampScale(scale);
    this.view.x = (width - this.world.width * this.view.k) / 2;
    this.view.y = (height - this.world.height * this.view.k) / 2;
    this.applyView();
  }

  clampScale(scale) {
    const floor = this.scaleFloor ?? FlyInWebApp.LAYOUT.minScale;
    return Math.min(FlyInWebApp.LAYOUT.maxScale, Math.max(floor, scale));
  }

  applyView() {
    this.view.x = this.clampAxis(this.view.x, this.world.width * this.view.k, this.stage.width);
    this.view.y = this.clampAxis(this.view.y, this.world.height * this.view.k, this.stage.height);
    this.viewport.setAttribute(
      "transform",
      `translate(${this.view.x} ${this.view.y}) scale(${this.view.k})`,
    );
    this.updateDetailLevel();
  }

  /** Keep the graph anchored to the stage so it can never be panned away. */
  clampAxis(value, worldSize, stageSize) {
    const padding = Math.min(140, stageSize * 0.35);
    const lowest = stageSize - worldSize - padding;
    const highest = padding;
    if (lowest > highest) return (stageSize - worldSize) / 2;
    return Math.min(highest, Math.max(lowest, value));
  }

  updateDetailLevel() {
    const {labelScale, capacityScale} = FlyInWebApp.LAYOUT;
    this.svg.classList.toggle("hide-labels", this.view.k < labelScale);
    this.svg.classList.toggle("hide-capacity", this.view.k < capacityScale);
    if (this.elements.zoomLevel) {
      this.elements.zoomLevel.textContent = `${Math.round(this.view.k * 100)}%`;
    }
  }

  zoomByStep(factor) {
    this.zoomAt(this.stage.width / 2, this.stage.height / 2, factor);
  }

  zoomAt(x, y, factor) {
    const scale = this.clampScale(this.view.k * factor);
    if (scale === this.view.k) return;
    const ratio = scale / this.view.k;
    this.view.x = x - (x - this.view.x) * ratio;
    this.view.y = y - (y - this.view.y) * ratio;
    this.view.k = scale;
    this.userAdjusted = true;
    this.applyView();
  }

  stagePoint(event) {
    const box = this.svg.getBoundingClientRect();
    return {x: event.clientX - box.left, y: event.clientY - box.top};
  }

  handleWheel(event) {
    event.preventDefault();
    const point = this.stagePoint(event);
    const step = event.deltaMode === 1 ? event.deltaY * 18 : event.deltaY;
    this.zoomAt(point.x, point.y, Math.exp(-step * 0.0016));
  }

  handlePointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.dragged = false;
    this.pointers.set(event.pointerId, this.stagePoint(event));
    this.pinchDistance = this.pointers.size === 2 ? this.pointerDistance() : null;
    this.svg.classList.add("grabbing");
  }

  handlePointerMove(event) {
    if (!this.pointers.has(event.pointerId)) return;
    const previous = this.pointers.get(event.pointerId);
    const point = this.stagePoint(event);
    this.pointers.set(event.pointerId, point);
    if (this.pointers.size >= 2) {
      const distance = this.pointerDistance();
      if (this.pinchDistance && distance > 0) {
        const center = this.pointerCenter();
        this.zoomAt(center.x, center.y, distance / this.pinchDistance);
      }
      this.pinchDistance = distance;
      this.dragged = true;
      return;
    }
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) this.dragged = true;
    this.view.x += dx;
    this.view.y += dy;
    this.userAdjusted = true;
    this.applyView();
  }

  handlePointerUp(event) {
    this.pointers.delete(event.pointerId);
    this.pinchDistance = this.pointers.size === 2 ? this.pointerDistance() : null;
    if (this.pointers.size === 0) {
      this.svg.classList.remove("grabbing");
      window.setTimeout(() => {
        this.dragged = false;
      }, 0);
    }
  }

  pointerDistance() {
    const [first, second] = [...this.pointers.values()];
    return Math.hypot(first.x - second.x, first.y - second.y);
  }

  pointerCenter() {
    const [first, second] = [...this.pointers.values()];
    return {x: (first.x + second.x) / 2, y: (first.y + second.y) / 2};
  }

  /** Trim long zone names in the middle so the distinctive suffix survives. */
  shortName(name) {
    return name.length > 15 ? `${name.slice(0, 8)}…${name.slice(-5)}` : name;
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
