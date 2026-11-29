---
name: opengame
description: OpenGame (CUHK MMLab) methodology and tooling adapted for Anfitrión de Fiestas: Config-First Architecture, Living Debug Protocol, Proactive Consistency Validator, and OpenGame-Bench multi-screen runtime/visual evaluation.
---

# OpenGame Party Engine Integration

Adaptación oficial de **OpenGame: Open Agentic Coding for Games** (`CUHK MMLab`) para juegos party web multijugador (Host TV + Mandos Móviles vía Socket.IO).

## 1. Principios de Arquitectura (Template & GDD Skill)
1. **Config-Driven First**: Los bancos de preguntas, dilemas, sílabas, paletas, tiempos base y textos de reglas viven en configuraciones declarativas (`config/` o JSON), jamás incrustados dentro de clases de motor.
2. **Base Class + Hooks (Sin Duplicación)**: Toda máquina de estados de minijuego hereda timers, ciclo de vida (`start`, `skipTimer`, `destroy`, `restartToLobby`), manejo de reconexiones y cálculo de empates/podio desde un motor base común (`BasePartyGame`), sobrescribiendo solo los hooks específicos de cada juego.
3. **Contrato Único Compartido (`Phase FSM Registry`)**: Cada estado (`phase`) emitido por el backend debe tener correspondencia verificada en:
   - Módulo TV (`public/tv/games/<gameId>.js`)
   - Módulo Mando Móvil (`public/controller/games/<gameId>.js`)
   - Metadatos CTA / Tutorial (`server/rules/gameRulesConfig.js`)

## 2. Protocolo Vivo de Depuración (`opengame/protocol.json`)
- **Entradas Proactivas**: Verificaciones estáticas previas al arranque (`npm run opengame:validate`) que detectan desincronización de assets, eventos Socket.IO huérfanos, fases sin vista en TV/Móvil, fugas de timers y código duplicado.
- **Entradas Reactivas**: Firmas de errores conocidos en tiempo de ejecución y su reparación verificada.

## 3. Pipeline de Evaluación (`OpenGame-Bench`)
Ejecutar `npm run opengame:bench` contra el servidor en vivo evalúa los **7 juegos** en **Chromium real (TV 1920x1080 + 3 Móviles 390x844)** bajo 3 ejes:
1. **Build & Runtime Health**: cero `pageerror`, cero 404 de assets, cero bloqueos de fase o timers colgados.
2. **Visual Usability**: cero pantallas en blanco entre transiciones, cero desbordamiento horizontal/vertical, sin solapamiento del Anfitrión/barras fijas y targets táctiles `>= 44px`.
3. **Intent Alignment & Playability**: ciclo completo jugable desde `HOW_TO_PLAY` hasta `RESULTS`/`PODIUM` en todos los modos del pack.

## Comandos Rápidos
- Validación estática proactiva: `npm run opengame:validate`
- Suite completa OpenGame-Bench (con servidor levantado): `npm run opengame:bench`
- Pruebas de integración backend: `npm test`
