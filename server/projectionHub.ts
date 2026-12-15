import type {
  CustomVerseSlide,
  ProjectionAudioState,
  ProjectionRoomSnapshot,
  SermonTopic,
  SlideAspectRatio,
  SlideTheme,
} from '../src/types';
import { normalizeSlideAspectRatio } from '../src/utils/slideUtils';
import { sanitizeProjectionAudioState } from '../src/utils/audioSync';

export interface ProjectionSocketLike {
  readyState: number;
  send(data: string): void;
}

export type ClientRole = 'controller' | 'display';

interface RoomEntry {
  snapshot: ProjectionRoomSnapshot;
  controllers: Set<ProjectionSocketLike>;
  displays: Set<ProjectionSocketLike>;
  lastHttpHostAt?: number;
  httpDisplays: Map<string, number>;
}

export interface HostPayload {
  preferredCode?: string;
  sermonId: string;
  sermonTitle: string;
  mainPassage: string;
  topics: SermonTopic[];
  currentTopicIndex: number;
  isBlackout?: boolean;
  slideTheme?: SlideTheme;
  presentationAspect?: SlideAspectRatio;
  customVerseSlide?: CustomVerseSlide | null;
  audioState?: ProjectionAudioState | null;
}

const VALID_THEMES = new Set<SlideTheme>(['noir', 'gold', 'minimal', 'warm']);
const ROOM_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const HTTP_HOST_ACTIVE_WINDOW_MS = 25_000;
const HTTP_DISPLAY_ACTIVE_WINDOW_MS = 12_000;

export function normalizePairingCode(raw: string): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/^IDE-?/i, '')
    .replace(/[^0-9]/g, '');
  return cleaned.slice(0, 6);
}

export function isValidPairingCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

function sanitizeTheme(theme?: string): SlideTheme {
  if (theme && VALID_THEMES.has(theme as SlideTheme)) {
    return theme as SlideTheme;
  }
  return 'noir';
}

function clampTopicIndex(index: number, topics: SermonTopic[]): number {
  if (!Array.isArray(topics) || topics.length === 0) return 0;
  const parsed = Number.isFinite(index) ? Math.floor(index) : 0;
  return Math.min(Math.max(0, parsed), topics.length - 1);
}

export class ProjectionHub {
  private rooms = new Map<string, RoomEntry>();
  private socketMembership = new Map<ProjectionSocketLike, { code: string; role: ClientRole }>();

  public pruneExpiredRooms(now = Date.now()): void {
    for (const [code, room] of this.rooms.entries()) {
      const hasClients = room.controllers.size > 0 || room.displays.size > 0;
      if (!hasClients && now - room.snapshot.updatedAt > ROOM_TTL_MS) {
        this.rooms.delete(code);
      }
    }
  }

  public generateCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      const candidate = String(Math.floor(100000 + Math.random() * 900000));
      if (!this.rooms.has(candidate)) {
        return candidate;
      }
    }
    return String(Date.now()).slice(-6);
  }

  public getRoomSnapshot(
    rawCode: string,
    options?: { displayClientId?: string }
  ): ProjectionRoomSnapshot | null {
    this.pruneExpiredRooms();
    const code = normalizePairingCode(rawCode);
    if (!isValidPairingCode(code)) return null;
    const room = this.rooms.get(code);
    if (!room) return null;

    if (options?.displayClientId) {
      const prevSize = this.countActiveHttpDisplays(room);
      room.httpDisplays.set(options.displayClientId, Date.now());
      const nextSize = this.countActiveHttpDisplays(room);
      if (nextSize !== prevSize && room.controllers.size > 0) {
        this.broadcastRoom(room);
      }
    }

    return this.buildPublicSnapshot(room);
  }

  private countActiveHttpDisplays(room: RoomEntry, now = Date.now()): number {
    for (const [id, ts] of room.httpDisplays.entries()) {
      if (now - ts > HTTP_DISPLAY_ACTIVE_WINDOW_MS) {
        room.httpDisplays.delete(id);
      }
    }
    return room.httpDisplays.size;
  }

  private buildPublicSnapshot(room: RoomEntry): ProjectionRoomSnapshot {
    const now = Date.now();
    const activeHttpDisplays = this.countActiveHttpDisplays(room, now);
    const hasHttpController =
      room.lastHttpHostAt !== undefined && now - room.lastHttpHostAt < HTTP_HOST_ACTIVE_WINDOW_MS;

    return {
      ...room.snapshot,
      connectedDisplays: Math.max(room.displays.size, activeHttpDisplays),
      controllerOnline: room.controllers.size > 0 || hasHttpController,
    };
  }

  private sendJson(socket: ProjectionSocketLike, payload: unknown): void {
    if (socket.readyState !== 1) return;
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      // Ignore broken socket write errors
    }
  }

  private broadcastRoom(room: RoomEntry): void {
    const snapshot = this.buildPublicSnapshot(room);
    room.snapshot.connectedDisplays = snapshot.connectedDisplays;
    room.snapshot.controllerOnline = snapshot.controllerOnline;

    const message = JSON.stringify({
      type: 'session:state',
      state: snapshot,
    });

    for (const sock of room.controllers) {
      if (sock.readyState === 1) {
        try {
          sock.send(message);
        } catch {}
      }
    }
    for (const sock of room.displays) {
      if (sock.readyState === 1) {
        try {
          sock.send(message);
        } catch {}
      }
    }
  }

  private detachSocket(socket: ProjectionSocketLike): void {
    const membership = this.socketMembership.get(socket);
    if (!membership) return;
    this.socketMembership.delete(socket);

    const room = this.rooms.get(membership.code);
    if (!room) return;

    if (membership.role === 'controller') {
      room.controllers.delete(socket);
    } else {
      room.displays.delete(socket);
    }

    this.broadcastRoom(room);
  }

  public hostRoom(socket: ProjectionSocketLike, payload: HostPayload): ProjectionRoomSnapshot {
    this.pruneExpiredRooms();
    this.detachSocket(socket);

    const normalizedPreferred = payload.preferredCode
      ? normalizePairingCode(payload.preferredCode)
      : '';
    const code = isValidPairingCode(normalizedPreferred)
      ? normalizedPreferred
      : this.generateCode();

    const safeTopics = Array.isArray(payload.topics) ? payload.topics.slice(0, 60) : [];
    const existing = this.rooms.get(code);

    const snapshot: ProjectionRoomSnapshot = {
      code,
      sermonId: String(payload.sermonId || 'sermon-live'),
      sermonTitle: String(payload.sermonTitle || 'Mensagem no Púlpito'),
      mainPassage: String(payload.mainPassage || ''),
      topics: safeTopics,
      currentTopicIndex: clampTopicIndex(payload.currentTopicIndex, safeTopics),
      isBlackout: Boolean(payload.isBlackout),
      slideTheme: sanitizeTheme(payload.slideTheme),
      presentationAspect: normalizeSlideAspectRatio(payload.presentationAspect),
      customVerseSlide: payload.customVerseSlide ?? null,
      audioState: sanitizeProjectionAudioState(payload.audioState),
      connectedDisplays: existing ? existing.displays.size : 0,
      controllerOnline: true,
      updatedAt: Date.now(),
    };

    const room: RoomEntry = existing || {
      snapshot,
      controllers: new Set(),
      displays: new Set(),
      httpDisplays: new Map(),
    };

    room.snapshot = snapshot;
    room.controllers.add(socket);
    this.rooms.set(code, room);
    this.socketMembership.set(socket, { code, role: 'controller' });

    this.broadcastRoom(room);
    return this.buildPublicSnapshot(room);
  }

  public createRestRoom(payload: HostPayload): ProjectionRoomSnapshot {
    this.pruneExpiredRooms();
    const normalizedPreferred = payload.preferredCode
      ? normalizePairingCode(payload.preferredCode)
      : '';
    const code = isValidPairingCode(normalizedPreferred)
      ? normalizedPreferred
      : this.generateCode();
    const safeTopics = Array.isArray(payload.topics) ? payload.topics.slice(0, 60) : [];
    const existing = this.rooms.get(code);
    const now = Date.now();
    const activeHttpDisplays = existing ? this.countActiveHttpDisplays(existing, now) : 0;

    const snapshot: ProjectionRoomSnapshot = {
      code,
      sermonId: String(payload.sermonId || 'sermon-live'),
      sermonTitle: String(payload.sermonTitle || 'Mensagem no Púlpito'),
      mainPassage: String(payload.mainPassage || ''),
      topics: safeTopics,
      currentTopicIndex: clampTopicIndex(payload.currentTopicIndex, safeTopics),
      isBlackout: Boolean(payload.isBlackout),
      slideTheme: sanitizeTheme(payload.slideTheme),
      presentationAspect: normalizeSlideAspectRatio(payload.presentationAspect),
      customVerseSlide: payload.customVerseSlide ?? null,
      audioState: sanitizeProjectionAudioState(payload.audioState),
      connectedDisplays: existing ? Math.max(existing.displays.size, activeHttpDisplays) : 0,
      controllerOnline: true,
      updatedAt: now,
    };

    const room: RoomEntry = existing || {
      snapshot,
      controllers: new Set(),
      displays: new Set(),
      httpDisplays: new Map(),
    };
    room.lastHttpHostAt = now;
    room.snapshot = snapshot;
    this.rooms.set(code, room);
    this.broadcastRoom(room);
    return this.buildPublicSnapshot(room);
  }

  public joinRoom(
    socket: ProjectionSocketLike,
    rawCode: string
  ): { ok: true; state: ProjectionRoomSnapshot } | { ok: false; error: string } {
    this.pruneExpiredRooms();
    const code = normalizePairingCode(rawCode);
    if (!isValidPairingCode(code)) {
      this.sendJson(socket, {
        type: 'session:error',
        error: 'Código inválido. Digite os 6 dígitos exibidos no tablet do pregador.',
      });
      return {
        ok: false,
        error: 'Código inválido. Digite os 6 dígitos exibidos no tablet do pregador.',
      };
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendJson(socket, {
        type: 'session:error',
        error: `Nenhuma transmissão ativa encontrada para o código ${code}. Verifique o tablet do pregador.`,
      });
      return {
        ok: false,
        error: `Nenhuma transmissão ativa encontrada para o código ${code}. Verifique o tablet do pregador.`,
      };
    }

    this.detachSocket(socket);
    room.displays.add(socket);
    this.socketMembership.set(socket, { code, role: 'display' });
    this.broadcastRoom(room);

    return { ok: true, state: this.buildPublicSnapshot(room) };
  }

  public updateRoom(
    socket: ProjectionSocketLike,
    rawCode: string,
    patch: Partial<
      Pick<
        ProjectionRoomSnapshot,
        | 'sermonId'
        | 'sermonTitle'
        | 'mainPassage'
        | 'topics'
        | 'currentTopicIndex'
        | 'isBlackout'
        | 'slideTheme'
          | 'presentationAspect'
          | 'customVerseSlide'
          | 'audioState'
        >
      >
    ): ProjectionRoomSnapshot | null {
      const membership = this.socketMembership.get(socket);
      const code = normalizePairingCode(rawCode || membership?.code || '');
      const room = this.rooms.get(code);
      if (!room) return null;

      // Displays may only advance slides/blackout if no dedicated check blocks it,
      // or we restrict full content mutation to controllers while allowing slide nav safely.
      const nextTopics = Array.isArray(patch.topics) ? patch.topics.slice(0, 60) : room.snapshot.topics;
      const nextIndex =
        patch.currentTopicIndex !== undefined
          ? clampTopicIndex(patch.currentTopicIndex, nextTopics)
          : clampTopicIndex(room.snapshot.currentTopicIndex, nextTopics);

      room.snapshot = {
        ...room.snapshot,
        sermonId: patch.sermonId !== undefined ? String(patch.sermonId) : room.snapshot.sermonId,
        sermonTitle:
          patch.sermonTitle !== undefined ? String(patch.sermonTitle) : room.snapshot.sermonTitle,
        mainPassage:
          patch.mainPassage !== undefined ? String(patch.mainPassage) : room.snapshot.mainPassage,
        topics: nextTopics,
        currentTopicIndex: nextIndex,
        isBlackout:
          patch.isBlackout !== undefined ? Boolean(patch.isBlackout) : room.snapshot.isBlackout,
        slideTheme:
          patch.slideTheme !== undefined ? sanitizeTheme(patch.slideTheme) : room.snapshot.slideTheme,
        presentationAspect:
          patch.presentationAspect !== undefined
            ? normalizeSlideAspectRatio(patch.presentationAspect)
            : room.snapshot.presentationAspect,
        customVerseSlide:
          patch.customVerseSlide !== undefined
            ? patch.customVerseSlide
            : room.snapshot.customVerseSlide,
        audioState:
          patch.audioState !== undefined
            ? sanitizeProjectionAudioState(patch.audioState)
            : room.snapshot.audioState ?? null,
        updatedAt: Date.now(),
      };

      this.broadcastRoom(room);
      return this.buildPublicSnapshot(room);
    }

  public regenerateCode(
    socket: ProjectionSocketLike,
    oldRawCode: string,
    payload: HostPayload
  ): ProjectionRoomSnapshot {
    const oldCode = normalizePairingCode(oldRawCode);
    const oldRoom = this.rooms.get(oldCode);
    if (oldRoom) {
      // Notify connected displays that the session code changed/ended
      for (const sock of oldRoom.displays) {
        this.sendJson(sock, {
          type: 'session:error',
          error: 'O pregador gerou um novo código de pareamento. Digite o novo código para reconectar.',
        });
        this.socketMembership.delete(sock);
      }
      for (const sock of oldRoom.controllers) {
        this.socketMembership.delete(sock);
      }
      this.rooms.delete(oldCode);
    }

    return this.hostRoom(socket, { ...payload, preferredCode: undefined });
  }

  public disconnect(socket: ProjectionSocketLike): void {
    this.detachSocket(socket);
  }

  public handleMessage(socket: ProjectionSocketLike, rawData: string): void {
    let msg: any;
    try {
      msg = JSON.parse(rawData);
    } catch {
      this.sendJson(socket, { type: 'session:error', error: 'Mensagem JSON inválida.' });
      return;
    }

    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'session:host': {
        this.hostRoom(socket, msg.payload || {});
        break;
      }
      case 'session:join': {
        this.joinRoom(socket, String(msg.code || ''));
        break;
      }
      case 'session:update': {
        this.updateRoom(socket, String(msg.code || ''), msg.patch || {});
        break;
      }
      case 'session:regenerate': {
        this.regenerateCode(socket, String(msg.oldCode || ''), msg.payload || {});
        break;
      }
      case 'ping': {
        this.sendJson(socket, { type: 'pong', ts: Date.now() });
        break;
      }
      default:
        break;
    }
  }
}
