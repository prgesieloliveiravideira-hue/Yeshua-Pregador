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
import { computeProjectedTopicsSignature } from '../src/utils/projectionDelta';

export interface ProjectionSocketLike {
  readyState: number;
  send(data: string): void;
}

export type ClientRole = 'controller' | 'display';

interface SocketCapability {
  supportsDelta: boolean;
  lastSentTopicsSig: string;
}

interface RoomEntry {
  snapshot: ProjectionRoomSnapshot;
  controllers: Set<ProjectionSocketLike>;
  displays: Set<ProjectionSocketLike>;
  lastHttpHostAt?: number;
  httpDisplays: Map<string, number>;
  fixedAliasCode?: string;
  topicsSignature: string;
  syncSeq: number;
}

export interface HostPayload {
  preferredCode?: string;
  fixedCode?: string;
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
  activeDeviceId?: string;
  controllerOnline?: boolean;
  waitingBackgroundUrl?: string;
  supportsDelta?: boolean;
  syncSeq?: number;
  topicsSignature?: string;
}

const VALID_THEMES = new Set<SlideTheme>(['noir', 'gold', 'minimal', 'warm']);
const ROOM_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const HTTP_HOST_ACTIVE_WINDOW_MS = 25_000;
const HTTP_DISPLAY_ACTIVE_WINDOW_MS = 12_000;

export function isFixedChurchCode(code: string): boolean {
  return code === 'FIXO' || /^FIXO_[a-zA-Z0-9_-]{4,64}$/.test(code);
}

export function normalizePairingCode(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^fixo$/i.test(trimmed)) return 'FIXO';
  if (/^fixo_/i.test(trimmed)) {
    const suffix = trimmed
      .slice(5)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    return suffix.length >= 4 ? `FIXO_${suffix}` : '';
  }
  const cleaned = trimmed
    .toUpperCase()
    .replace(/^IDE-?/i, '')
    .replace(/[^0-9]/g, '');
  return cleaned.slice(0, 6);
}

export function isValidPairingCode(code: string): boolean {
  return /^\d{6}$/.test(code) || isFixedChurchCode(code);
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
  private socketCapabilities = new WeakMap<ProjectionSocketLike, SocketCapability>();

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
    options?: { displayClientId?: string; knownSig?: string }
  ): (ProjectionRoomSnapshot & { topicsOmitted?: boolean }) | null {
    this.pruneExpiredRooms();
    const code = normalizePairingCode(rawCode);
    if (!isValidPairingCode(code)) return null;
    let room = this.rooms.get(code);
    if (!room) {
      if (!isFixedChurchCode(code)) return null;
      const now = Date.now();
      room = {
        snapshot: {
          code,
          sermonId: 'waiting-fixed',
          sermonTitle: 'Telão Fixo da Igreja Local',
          mainPassage: '',
          topics: [],
          currentTopicIndex: 0,
          isBlackout: false,
          slideTheme: 'noir',
          presentationAspect: '16:9',
          customVerseSlide: null,
          audioState: null,
          connectedDisplays: 0,
          controllerOnline: false,
          updatedAt: now,
          syncSeq: 0,
          topicsSignature: '',
        },
        controllers: new Set(),
        displays: new Set(),
        httpDisplays: new Map(),
        fixedAliasCode: code,
        topicsSignature: '',
        syncSeq: 0,
      };
      this.rooms.set(code, room);
    }

    if (options?.displayClientId) {
      const prevSize = this.countActiveHttpDisplays(room);
      room.httpDisplays.set(options.displayClientId, Date.now());
      const nextSize = this.countActiveHttpDisplays(room);
      if (nextSize !== prevSize && room.controllers.size > 0) {
        this.broadcastRoom(room);
      }
    }

    const publicSnapshot = this.buildPublicSnapshot(room);
    if (
      options?.knownSig &&
      room.topicsSignature &&
      options.knownSig === room.topicsSignature
    ) {
      return {
        ...publicSnapshot,
        topics: [],
        topicsOmitted: true,
      };
    }

    return publicSnapshot;
  }

  private countActiveHttpDisplays(room: RoomEntry, now = Date.now()): number {
    for (const [id, ts] of room.httpDisplays.entries()) {
      if (now - ts > HTTP_DISPLAY_ACTIVE_WINDOW_MS) {
        room.httpDisplays.delete(id);
      }
    }
    return room.httpDisplays.size;
  }

  private countRoomDisplays(room: RoomEntry, now = Date.now()): number {
    return Math.max(room.displays.size, this.countActiveHttpDisplays(room, now));
  }

  private buildPublicSnapshot(room: RoomEntry): ProjectionRoomSnapshot {
    const now = Date.now();
    const hasHttpController =
      room.lastHttpHostAt !== undefined && now - room.lastHttpHostAt < HTTP_HOST_ACTIVE_WINDOW_MS;

    let totalDisplays = this.countRoomDisplays(room, now);
    if (room.fixedAliasCode && room.fixedAliasCode !== room.snapshot.code) {
      const aliasRoom = this.rooms.get(room.fixedAliasCode);
      if (aliasRoom) totalDisplays += this.countRoomDisplays(aliasRoom, now);
    }
    if (room.snapshot.code !== 'FIXO' && room.fixedAliasCode !== 'FIXO') {
      const genericFixed = this.rooms.get('FIXO');
      if (genericFixed && genericFixed.snapshot.sermonId !== 'waiting-fixed') {
        totalDisplays += this.countRoomDisplays(genericFixed, now);
      }
    }

    return {
      ...room.snapshot,
      connectedDisplays: totalDisplays,
      controllerOnline:
        room.controllers.size > 0 || hasHttpController || room.snapshot.controllerOnline,
      syncSeq: room.syncSeq,
      topicsSignature: room.topicsSignature,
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

  private sendToSocketSet(
    sockets: Set<ProjectionSocketLike>,
    room: RoomEntry,
    snapshot: ProjectionRoomSnapshot,
    getFullMessage: () => string,
    getDeltaMessage: () => string
  ): void {
    for (const sock of sockets) {
      if (sock.readyState !== 1) continue;
      try {
        const caps = this.socketCapabilities.get(sock);
        if (
          caps?.supportsDelta &&
          room.topicsSignature &&
          caps.lastSentTopicsSig === room.topicsSignature
        ) {
          sock.send(getDeltaMessage());
        } else {
          sock.send(getFullMessage());
          if (caps) {
            caps.lastSentTopicsSig = room.topicsSignature;
          }
        }
      } catch {
        // Ignore broken socket write errors
      }
    }
  }

  private broadcastRoom(room: RoomEntry): void {
    const snapshot = this.buildPublicSnapshot(room);
    room.snapshot.connectedDisplays = snapshot.connectedDisplays;
    room.snapshot.controllerOnline = snapshot.controllerOnline;

    let cachedFullMessage: string | null = null;
    let cachedDeltaMessage: string | null = null;

    const getFullMessage = () => {
      if (cachedFullMessage === null) {
        cachedFullMessage = JSON.stringify({
          type: 'session:state',
          state: snapshot,
        });
      }
      return cachedFullMessage;
    };

    const getDeltaMessage = () => {
      if (cachedDeltaMessage === null) {
        cachedDeltaMessage = JSON.stringify({
          type: 'session:delta',
          code: snapshot.code,
          delta: {
            code: snapshot.code,
            currentTopicIndex: snapshot.currentTopicIndex,
            isBlackout: snapshot.isBlackout,
            slideTheme: snapshot.slideTheme,
            presentationAspect: snapshot.presentationAspect,
            customVerseSlide: snapshot.customVerseSlide,
            audioState: snapshot.audioState,
            connectedDisplays: snapshot.connectedDisplays,
            controllerOnline: snapshot.controllerOnline,
            activeDeviceId: snapshot.activeDeviceId,
            updatedAt: snapshot.updatedAt,
            syncSeq: room.syncSeq,
            topicsSignature: room.topicsSignature,
          },
        });
      }
      return cachedDeltaMessage;
    };

    this.sendToSocketSet(room.controllers, room, snapshot, getFullMessage, getDeltaMessage);
    this.sendToSocketSet(room.displays, room, snapshot, getFullMessage, getDeltaMessage);
  }

  private mirrorToFixedTargets(
    sourceRoom: RoomEntry,
    viaHttp: boolean,
    explicitFixedCode?: string
  ): void {
    const alias = explicitFixedCode ? normalizePairingCode(explicitFixedCode) : sourceRoom.fixedAliasCode;
    const targets = new Set<string>();
    if (alias && isFixedChurchCode(alias) && alias !== sourceRoom.snapshot.code) {
      targets.add(alias);
    }
    // Only mirror to generic 'FIXO' when the source itself is a fixed church session or explicitly aliased
    if (
      (isFixedChurchCode(sourceRoom.snapshot.code) || Boolean(alias)) &&
      sourceRoom.snapshot.code !== 'FIXO'
    ) {
      targets.add('FIXO');
    }
    if (targets.size === 0) return;

    const now = Date.now();
    for (const targetCode of targets) {
      const existing = this.rooms.get(targetCode);
      const mirroredSnapshot: ProjectionRoomSnapshot = {
        ...sourceRoom.snapshot,
        code: targetCode,
        connectedDisplays: existing ? this.countRoomDisplays(existing, now) : 0,
        controllerOnline:
          (sourceRoom.controllers.size > 0 ||
            (viaHttp && sourceRoom.lastHttpHostAt !== undefined)) &&
          sourceRoom.snapshot.controllerOnline,
        updatedAt: now,
        syncSeq: sourceRoom.syncSeq,
        topicsSignature: sourceRoom.topicsSignature,
      };
      const targetRoom: RoomEntry = existing || {
        snapshot: mirroredSnapshot,
        controllers: new Set(),
        displays: new Set(),
        httpDisplays: new Map(),
        topicsSignature: sourceRoom.topicsSignature,
        syncSeq: sourceRoom.syncSeq,
      };
      if (viaHttp) {
        targetRoom.lastHttpHostAt = sourceRoom.lastHttpHostAt;
      }
      targetRoom.topicsSignature = sourceRoom.topicsSignature;
      targetRoom.syncSeq = sourceRoom.syncSeq;
      targetRoom.snapshot = mirroredSnapshot;
      this.rooms.set(targetCode, targetRoom);
      this.broadcastRoom(targetRoom);
    }
  }

  private detachSocket(socket: ProjectionSocketLike, nextCode?: string): void {
    const membership = this.socketMembership.get(socket);
    if (!membership) return;
    this.socketMembership.delete(socket);

    const room = this.rooms.get(membership.code);
    if (!room) return;

    if (membership.role === 'controller') {
      room.controllers.delete(socket);
      const hasHttpController =
        room.lastHttpHostAt !== undefined && Date.now() - room.lastHttpHostAt < HTTP_HOST_ACTIVE_WINDOW_MS;
      room.snapshot.controllerOnline = room.controllers.size > 0 || hasHttpController;
      if (
        nextCode &&
        nextCode !== membership.code &&
        room.controllers.size === 0 &&
        !isFixedChurchCode(membership.code)
      ) {
        for (const disp of room.displays) {
          this.socketMembership.delete(disp);
        }
        this.rooms.delete(membership.code);
        return;
      }
    } else {
      room.displays.delete(socket);
    }

    this.broadcastRoom(room);
  }

  public hostRoom(socket: ProjectionSocketLike, payload: HostPayload): ProjectionRoomSnapshot {
    this.pruneExpiredRooms();

    const normalizedPreferred = payload.preferredCode
      ? normalizePairingCode(payload.preferredCode)
      : '';
    const code = isValidPairingCode(normalizedPreferred)
      ? normalizedPreferred
      : this.generateCode();

    this.detachSocket(socket, code);

    const normalizedFixed = payload.fixedCode
      ? normalizePairingCode(payload.fixedCode)
      : '';
    const fixedAliasCode = isFixedChurchCode(normalizedFixed) ? normalizedFixed : undefined;

    const safeTopics = Array.isArray(payload.topics) ? payload.topics.slice(0, 60) : [];
    const existing = this.rooms.get(code);
    const sermonId = String(payload.sermonId || 'sermon-live');
    const sermonTitle = String(payload.sermonTitle || 'Mensagem no Púlpito');
    const mainPassage = String(payload.mainPassage || '');
    const activeDeviceId =
      typeof payload.activeDeviceId === 'string' && payload.activeDeviceId.trim()
        ? payload.activeDeviceId.trim().slice(0, 64)
        : existing?.snapshot.activeDeviceId;
    const topicsSignature =
      typeof payload.topicsSignature === 'string' && payload.topicsSignature
        ? payload.topicsSignature
        : computeProjectedTopicsSignature({
            sermonId,
            sermonTitle,
            mainPassage,
            topics: safeTopics,
          });
    const nextSeq = Math.max((existing?.syncSeq || 0) + 1, Number(payload.syncSeq) || 0);

    const snapshot: ProjectionRoomSnapshot = {
      code,
      sermonId,
      sermonTitle,
      mainPassage,
      topics: safeTopics,
      currentTopicIndex: clampTopicIndex(payload.currentTopicIndex, safeTopics),
      isBlackout: Boolean(payload.isBlackout),
      slideTheme: sanitizeTheme(payload.slideTheme),
      presentationAspect: normalizeSlideAspectRatio(payload.presentationAspect),
      customVerseSlide: payload.customVerseSlide ?? null,
      audioState: sanitizeProjectionAudioState(payload.audioState),
      connectedDisplays: existing ? existing.displays.size : 0,
      controllerOnline: payload.controllerOnline ?? true,
      ...(activeDeviceId ? { activeDeviceId } : {}),
      ...(typeof payload.waitingBackgroundUrl === 'string' && payload.waitingBackgroundUrl.trim()
        ? { waitingBackgroundUrl: payload.waitingBackgroundUrl.trim() }
        : existing?.snapshot.waitingBackgroundUrl
        ? { waitingBackgroundUrl: existing.snapshot.waitingBackgroundUrl }
        : {}),
      updatedAt: Date.now(),
      syncSeq: nextSeq,
      topicsSignature,
    };

    const room: RoomEntry = existing || {
      snapshot,
      controllers: new Set(),
      displays: new Set(),
      httpDisplays: new Map(),
      topicsSignature,
      syncSeq: nextSeq,
    };

    room.fixedAliasCode = fixedAliasCode;
    room.topicsSignature = topicsSignature;
    room.syncSeq = nextSeq;
    room.snapshot = snapshot;
    room.controllers.add(socket);
    this.rooms.set(code, room);
    this.socketMembership.set(socket, { code, role: 'controller' });

    // Controller already holds its own topics locally, so mark signature synced immediately to prevent echoing megabytes back
    if (payload.supportsDelta) {
      this.socketCapabilities.set(socket, {
        supportsDelta: true,
        lastSentTopicsSig: topicsSignature,
      });
    } else {
      this.socketCapabilities.delete(socket);
    }

    this.mirrorToFixedTargets(room, false, room.fixedAliasCode);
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
    const normalizedFixed = payload.fixedCode
      ? normalizePairingCode(payload.fixedCode)
      : '';
    const fixedAliasCode = isFixedChurchCode(normalizedFixed) ? normalizedFixed : undefined;

    const existing = this.rooms.get(code);
    const safeTopics = Array.isArray(payload.topics)
      ? payload.topics.slice(0, 60)
      : existing?.snapshot.topics || [];
    const now = Date.now();
    const activeHttpDisplays = existing ? this.countActiveHttpDisplays(existing, now) : 0;
    const sermonId = String(payload.sermonId || existing?.snapshot.sermonId || 'sermon-live');
    const sermonTitle = String(
      payload.sermonTitle || existing?.snapshot.sermonTitle || 'Mensagem no Púlpito'
    );
    const mainPassage =
      payload.mainPassage !== undefined
        ? String(payload.mainPassage || '')
        : existing?.snapshot.mainPassage || '';
    const topicsSignature =
      typeof payload.topicsSignature === 'string' && payload.topicsSignature
        ? payload.topicsSignature
        : computeProjectedTopicsSignature({
            sermonId,
            sermonTitle,
            mainPassage,
            topics: safeTopics,
          });
    const nextSeq = Math.max((existing?.syncSeq || 0) + 1, Number(payload.syncSeq) || 0);

    const activeDeviceId =
      typeof payload.activeDeviceId === 'string' && payload.activeDeviceId.trim()
        ? payload.activeDeviceId.trim().slice(0, 64)
        : existing?.snapshot.activeDeviceId;

    const snapshot: ProjectionRoomSnapshot = {
      code,
      sermonId,
      sermonTitle,
      mainPassage,
      topics: safeTopics,
      currentTopicIndex: clampTopicIndex(payload.currentTopicIndex, safeTopics),
      isBlackout: Boolean(payload.isBlackout),
      slideTheme: sanitizeTheme(payload.slideTheme),
      presentationAspect: normalizeSlideAspectRatio(payload.presentationAspect),
      customVerseSlide: payload.customVerseSlide ?? null,
      audioState: sanitizeProjectionAudioState(payload.audioState),
      connectedDisplays: existing ? Math.max(existing.displays.size, activeHttpDisplays) : 0,
      controllerOnline: payload.controllerOnline ?? true,
      ...(activeDeviceId ? { activeDeviceId } : {}),
      ...(typeof payload.waitingBackgroundUrl === 'string' && payload.waitingBackgroundUrl.trim()
        ? { waitingBackgroundUrl: payload.waitingBackgroundUrl.trim() }
        : existing?.snapshot.waitingBackgroundUrl
        ? { waitingBackgroundUrl: existing.snapshot.waitingBackgroundUrl }
        : {}),
      updatedAt: now,
      syncSeq: nextSeq,
      topicsSignature,
    };

    const room: RoomEntry = existing || {
      snapshot,
      controllers: new Set(),
      displays: new Set(),
      httpDisplays: new Map(),
      topicsSignature,
      syncSeq: nextSeq,
    };
    room.fixedAliasCode = fixedAliasCode;
    room.lastHttpHostAt = payload.controllerOnline === false ? undefined : now;
    room.topicsSignature = topicsSignature;
    room.syncSeq = nextSeq;
    room.snapshot = snapshot;
    this.rooms.set(code, room);
    this.mirrorToFixedTargets(room, true, room.fixedAliasCode);
    this.broadcastRoom(room);
    return this.buildPublicSnapshot(room);
  }

  public joinRoom(
    socket: ProjectionSocketLike,
    rawCode: string,
    options?: { supportsDelta?: boolean }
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

    let room = this.rooms.get(code);
    if (!room) {
      if (isFixedChurchCode(code)) {
        const waitingSnapshot: ProjectionRoomSnapshot = {
          code,
          sermonId: 'waiting-fixed',
          sermonTitle: 'Telão Fixo da Igreja Local',
          mainPassage: '',
          topics: [],
          currentTopicIndex: 0,
          isBlackout: false,
          slideTheme: 'noir',
          presentationAspect: '16:9',
          customVerseSlide: null,
          audioState: null,
          connectedDisplays: 1,
          controllerOnline: false,
          updatedAt: Date.now(),
          syncSeq: 0,
          topicsSignature: '',
        };
        room = {
          snapshot: waitingSnapshot,
          controllers: new Set(),
          displays: new Set(),
          httpDisplays: new Map(),
          topicsSignature: '',
          syncSeq: 0,
        };
        this.rooms.set(code, room);
      } else {
        this.sendJson(socket, {
          type: 'session:error',
          error: `Nenhuma transmissão ativa encontrada para o código ${code}. Verifique o tablet do pregador.`,
        });
        return {
          ok: false,
          error: `Nenhuma transmissão ativa encontrada para o código ${code}. Verifique o tablet do pregador.`,
        };
      }
    }

    this.detachSocket(socket);
    room.displays.add(socket);
    this.socketMembership.set(socket, { code, role: 'display' });
    if (options?.supportsDelta) {
      this.socketCapabilities.set(socket, {
        supportsDelta: true,
        lastSentTopicsSig: '',
      });
    } else {
      this.socketCapabilities.delete(socket);
    }
    this.broadcastRoom(room);

    return { ok: true, state: this.buildPublicSnapshot(room) };
  }

  private applyPatchToRoom(
    room: RoomEntry,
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
        | 'activeDeviceId'
        | 'controllerOnline'
        | 'waitingBackgroundUrl'
        | 'syncSeq'
        | 'topicsSignature'
      >
    > & { fixedCode?: string },
    viaHttp: boolean
  ): ProjectionRoomSnapshot {
    if (patch.fixedCode) {
      const normalizedFixed = normalizePairingCode(patch.fixedCode);
      if (isFixedChurchCode(normalizedFixed)) {
        room.fixedAliasCode = normalizedFixed;
      }
    }

    const topicsChanged = Array.isArray(patch.topics);
    const nextSermonId =
      patch.sermonId !== undefined ? String(patch.sermonId) : room.snapshot.sermonId;
    const nextSermonTitle =
      patch.sermonTitle !== undefined ? String(patch.sermonTitle) : room.snapshot.sermonTitle;
    const nextMainPassage =
      patch.mainPassage !== undefined ? String(patch.mainPassage) : room.snapshot.mainPassage;
    const nextTopics = topicsChanged ? patch.topics!.slice(0, 60) : room.snapshot.topics;
    const nextIndex =
      patch.currentTopicIndex !== undefined
        ? clampTopicIndex(patch.currentTopicIndex, nextTopics)
        : clampTopicIndex(room.snapshot.currentTopicIndex, nextTopics);

    const nextTopicsSig =
      typeof patch.topicsSignature === 'string' && patch.topicsSignature
        ? patch.topicsSignature
        : topicsChanged ||
          patch.sermonId !== undefined ||
          patch.sermonTitle !== undefined ||
          patch.mainPassage !== undefined
        ? computeProjectedTopicsSignature({
            sermonId: nextSermonId,
            sermonTitle: nextSermonTitle,
            mainPassage: nextMainPassage,
            topics: nextTopics,
          })
        : room.topicsSignature;

    const nextSeq = Math.max(room.syncSeq + 1, Number(patch.syncSeq) || 0);
    const now = Date.now();
    if (viaHttp) {
      room.lastHttpHostAt = patch.controllerOnline === false ? undefined : now;
    }
    const nextDeviceId =
      typeof patch.activeDeviceId === 'string' && patch.activeDeviceId.trim()
        ? patch.activeDeviceId.trim().slice(0, 64)
        : room.snapshot.activeDeviceId;
    const nextWaitingBg =
      typeof patch.waitingBackgroundUrl === 'string' && patch.waitingBackgroundUrl.trim()
        ? patch.waitingBackgroundUrl.trim()
        : room.snapshot.waitingBackgroundUrl;
    room.topicsSignature = nextTopicsSig;
    room.syncSeq = nextSeq;
    room.snapshot = {
      ...room.snapshot,
      sermonId: nextSermonId,
      sermonTitle: nextSermonTitle,
      mainPassage: nextMainPassage,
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
      ...(nextDeviceId ? { activeDeviceId: nextDeviceId } : {}),
      ...(nextWaitingBg ? { waitingBackgroundUrl: nextWaitingBg } : {}),
      controllerOnline:
        patch.controllerOnline !== undefined ? Boolean(patch.controllerOnline) : true,
      updatedAt: now,
      syncSeq: nextSeq,
      topicsSignature: nextTopicsSig,
    };

    this.mirrorToFixedTargets(room, viaHttp, room.fixedAliasCode);
    this.broadcastRoom(room);
    return this.buildPublicSnapshot(room);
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
        | 'activeDeviceId'
        | 'controllerOnline'
        | 'waitingBackgroundUrl'
        | 'syncSeq'
        | 'topicsSignature'
      >
    > & { fixedCode?: string }
  ): ProjectionRoomSnapshot | null {
    const membership = this.socketMembership.get(socket);
    const code = normalizePairingCode(rawCode || membership?.code || '');
    const room = this.rooms.get(code);
    if (!room) return null;
    return this.applyPatchToRoom(room, patch, false);
  }

  public updateRestRoom(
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
        | 'activeDeviceId'
        | 'controllerOnline'
        | 'waitingBackgroundUrl'
        | 'syncSeq'
        | 'topicsSignature'
      >
    > & { fixedCode?: string }
  ): ProjectionRoomSnapshot | null {
    const code = normalizePairingCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return null;
    return this.applyPatchToRoom(room, patch, true);
  }

  public regenerateCode(
    socket: ProjectionSocketLike,
    oldRawCode: string,
    payload: HostPayload
  ): ProjectionRoomSnapshot {
    const oldCode = normalizePairingCode(oldRawCode);
    const oldRoom = this.rooms.get(oldCode);
    const preservedFixedAlias = oldRoom?.fixedAliasCode;
    if (oldRoom && !isFixedChurchCode(oldCode)) {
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

    return this.hostRoom(socket, {
      ...payload,
      preferredCode: undefined,
      fixedCode: payload.fixedCode || preservedFixedAlias,
    });
  }

  public stopRoom(rawCode: string, deviceId?: string): boolean {
    const code = normalizePairingCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return false;
    const cleanDevice = typeof deviceId === 'string' ? deviceId.trim() : '';

    if (isFixedChurchCode(code)) {
      if (cleanDevice && room.snapshot.activeDeviceId && room.snapshot.activeDeviceId !== cleanDevice) {
        return false;
      }
      room.lastHttpHostAt = undefined;
      for (const ctrl of room.controllers) {
        this.socketMembership.delete(ctrl);
      }
      room.controllers.clear();
      room.syncSeq += 1;
      room.snapshot = {
        ...room.snapshot,
        controllerOnline: false,
        activeDeviceId: undefined,
        updatedAt: Date.now(),
        syncSeq: room.syncSeq,
      };
      this.mirrorToFixedTargets(room, false, room.fixedAliasCode);
      this.broadcastRoom(room);
      return true;
    }

    for (const sock of room.controllers) {
      this.socketMembership.delete(sock);
    }
    for (const sock of room.displays) {
      this.sendJson(sock, {
        type: 'session:error',
        error: 'A apresentação desta sala foi encerrada pelo pregador.',
      });
      this.socketMembership.delete(sock);
    }
    this.rooms.delete(code);
    return true;
  }

  public countActiveRooms(): number {
    this.pruneExpiredRooms();
    return this.rooms.size;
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
        this.joinRoom(socket, String(msg.code || ''), {
          supportsDelta: Boolean(msg.supportsDelta),
        });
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
      case 'session:stop': {
        const membership = this.socketMembership.get(socket);
        const targetCode = String(msg.code || membership?.code || '');
        if (targetCode) {
          this.stopRoom(targetCode, typeof msg.deviceId === 'string' ? msg.deviceId : undefined);
        }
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
