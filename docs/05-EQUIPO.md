# Equipo y forma de trabajo

## Transparencia sobre los "agentes"

Este proyecto se construyó en una sola sesión de Claude Code.

- **Ejecutados como subagentes reales e independientes:**
  - **Agente 5, Flight Data Specialist:** investigación web de proveedores y aerolíneas (Fase 1).
  - **Agentes 7 y 8, Security & Performance y Code Reviewer:** revisión cruzada de solo lectura de todo el código (Fase 5).
- **Simulados por la sesión principal**, con responsabilidades separadas: los agentes 1 (PM/Arquitecto), 2 (UX/UI), 3 (Frontend), 4 (Backend) y 6 (QA).

## Reparto y entregables

| Agente | Entregable |
|---|---|
| 1 · PM/Arquitecto | Contratos `shared/`, arquitectura, decisiones aprobadas ([02-ARQUITECTURA](02-ARQUITECTURA.md)) |
| 2 · UX/UI | Sistema visual `web/src/styles.css`, flujo y colores ([03-DISENO](03-DISENO.md)) |
| 3 · Frontend | `web/src/**` |
| 4 · Backend | `server/src/**` |
| 5 · Datos | [01-INVESTIGACION](01-INVESTIGACION.md) y adaptadores `server/src/providers/*` |
| 6 · QA | `server/test/**`, `web/src/test/**`, pruebas en navegador ([04-QA](04-QA.md)) |
| 7 · Seguridad y rendimiento | Revisión y correcciones ([04-QA](04-QA.md)) |
| 8 · Code Reviewer | Revisión y correcciones ([04-QA](04-QA.md)) |
