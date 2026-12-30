// Re-exporta a implementação principal dentro de api/_messagesDb.ts para manter
// o servidor local (server.ts) e os testes usando uma única fonte de verdade.
export * from '../api/_messagesDb.js';
