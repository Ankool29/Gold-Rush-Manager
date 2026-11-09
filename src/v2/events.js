export class EventLog {
  constructor() {
    this.events = [];
    this.byId = new Map();
    this.nextId = 0;
  }

  add(event = {}, id = null) {
    const eventId = id == null ? this.nextId++ : id;
    if (!Number.isInteger(eventId) || eventId < 0) {
      throw new RangeError("id d'événement invalide");
    }
    if (this.byId.has(eventId)) {
      throw new RangeError(`événement déjà enregistré: ${eventId}`);
    }
    const record = { ...event, id: eventId };
    this.events.push(record);
    this.byId.set(eventId, record);
    if (eventId >= this.nextId) this.nextId = eventId + 1;
    return record;
  }

  get(id) {
    return this.byId.get(id) ?? null;
  }

  all() {
    return this.events.slice();
  }

  get length() {
    return this.events.length;
  }

  toJSON() {
    return this.events.slice();
  }
}
