# Reporte — UI de preguntas de opencode (`question.asked`)

Fecha: 2026-12-05 · Estado: **implementado** · Autorización: opción 3 (bloquear envío hasta contestar todas)

## Alcance

Revisar dos síntomas reportados al responder preguntas en Pixel Office:

1. Las opciones aparecen repetidas y no se muestran sus descripciones.
2. Con más de una pregunta, no hay forma de verlas todas.

Método: inspección del código, tipos reales del SDK de opencode 2.4.x y reproducción en ejecución con el
`V2Mapper` real y un `Hub`/`Store` de la oficina.

## Confirmación

### 1. Opciones duplicadas — confirmado

En `web/panel.ts`, `askBox()` pinta las opciones dos veces:

- Primero, para **cualquier** ask con `options`, crea `div.ask-opts` con un `span.opt` por etiqueta.
- Después, en la rama de pregunta, vuelve a pintar las mismas etiquetas:
  - con `caps.question === true`: botones de respuesta;
  - sin API de preguntas (el caso actual): botones `chip.copy`.

Reproducción con el evento V2 real (2 preguntas, 2 opciones cada una) y `caps.question = false`:

```
staticOpts:  ["Postgres", "SQLite"]
copyChips:   ["Postgres", "SQLite"]
countPostgres: 2
countSQLite:  2
```

HTML resultante (recortado):

```html
<div class="ask question">
  <div class="ask-title">¿Qué base de datos?</div>
  <div class="ask-opts"><span class="opt">Postgres</span><span class="opt">SQLite</span></div>
  <div class="ask-opts">
    <button class="chip copy">Postgres</button>
    <button class="chip copy">SQLite</button>
  </div>
  <div class="muted-inline">This opencode version has no question API...</div>
</div>
```

Con `caps.question === true` la duplicación también existe (chips estáticos + botones de respuesta), aunque el host
actual no expone `question.reply`.

### 2. Descripciones ausentes — confirmado

El SDK define:

```ts
QuestionOption = { label: string; description: string }
QuestionInfo   = { question: string; header: string; options: QuestionOption[]; multiple?: boolean; custom?: boolean }
```

El mapper (`src/v2.ts`) y el store (`src/store.ts`) convierten las opciones a `string[]` y descartan
`description`. La reproducción devolvió `hasDescriptions: []` para las cuatro descripciones enviadas.

El tipo interno `Ask` solo admite `options?: string[]` y `multiple?: boolean`; no hay sitio para descripciones.

### 3. Varias preguntas — confirmado

El evento real trae `data.questions: QuestionInfo[]`, pero:

- `src/v2.ts` usa `p.questions[0]` y el comentario lo explicita: *“one ask per event: the panel only renders the
  first question”*.
- `src/store.ts` vuelve a usar `p.questions[0]` y guarda una sola `title/options`.

Reproducción con dos preguntas:

```
hasFirst:  true   ("¿Qué base de datos?")
hasSecond: false  ("¿Qué framework?")
```

Payload que recibe la UI (`/api/state`):

```json
{
  "kind": "question",
  "id": "q-demo",
  "title": "¿Qué base de datos?",
  "options": ["Postgres", "SQLite"],
  "multiple": false
}
```

La segunda pregunta, su `header`, sus opciones y todas las descripciones se pierden antes de llegar al navegador.

## Causa raíz

| Síntoma | Causa |
|---|---|
| Opciones repetidas | `askBox()` pinta `ask.options` incondicionalmente y la rama de pregunta las vuelve a pintar como botones/chips. |
| Sin descripciones | El mapper/store reducen `QuestionOption[]` a `string[]`; `Ask` no tiene campo para descripciones. |
| Solo una pregunta | Mapper y store indexan `questions[0]`; `Ask` no guarda la lista completa. |

## Propuesta de solución (pendiente de autorización)

### Modelo de datos (`src/types.ts`)

Añadir estructuras sin romper permisos ni eventos antiguos:

```ts
export interface AskOption { label: string; description?: string }
export interface AskQuestion {
  question: string;
  header?: string;
  options: AskOption[];
  multiple?: boolean;
  custom?: boolean;
}
export interface Ask {
  // campos actuales...
  options?: string[];        // compatibilidad / permisos
  questions?: AskQuestion[]; // nuevo: payload completo
}
```

Límites para no inflar el SSE: máx. 10 preguntas, 12 opciones por pregunta, 120 caracteres por etiqueta y 300 por
descripción.

### Mapper y store

- `src/v2.ts`: mapear **todas** las `questions`, conservando `label`, `description`, `header`, `multiple` y
  `custom`; mantener `title`, `options` y `multiple` del primer elemento como compatibilidad. El fallback `form.*`
  sigue igual.
- `src/store.ts`: guardar `questions` completo en el `Ask`, con los mismos límites; `title` sigue siendo la primera
  pregunta para listas/atención.

### Panel (`web/panel.ts`)

- Eliminar el bloque `ask-opts` incondicional para preguntas; pintar cada opción **una sola vez**.
- Renderizar todas las preguntas como secciones:
  - “Pregunta 1 de N” + `header` + texto completo.
  - Opciones como tarjetas/botones con **label + descripción**.
  - `multiple`: selección múltiple; si no, selección única.
  - Estado de respuestas por pregunta (`answers` pasa de un `Set` por ask a un `Map` por pregunta).
  - Un solo **Enviar respuestas** al final, deshabilitado hasta responder todas; payload
    `answers: [["Postgres"], ["Next.js"]]`.
  - **Rechazar** sigue disponible.
- Sin `question.reply` (host actual): mostrar todas las preguntas y opciones con descripción y botones de copiar,
  sin duplicar etiquetas. Añadir “Copiar todas” si aporta.
- `custom`: si una pregunta admite respuesta libre, mostrar un campo de texto; su valor se envía como etiqueta.
  Si no se implementa, indicarlo explícitamente en la UI.
- i18n: nuevas claves (`questionOf`, `chooseOne`, `chooseMany`, `sendAnswers`, `answerRequired`, etc.) en EN/ES.

### Tests

- Unitarios:
  - mapper conserva 2 preguntas, descripciones, `multiple` y `custom`;
  - store guarda `questions` y mantiene compatibilidad;
  - panel: cada etiqueta aparece **una vez**, descripciones visibles, ambas preguntas visibles;
  - envío multi-pregunta produce `[["Postgres"], ["Next.js"]]`;
  - fallback sin API muestra todas y copia sin duplicar.
- E2E (fixture): pregunta de 2 ítems con descripciones; comprobar las dos preguntas y el payload de respuesta.
- Actualizar los tests existentes que esperan `options: string[]` si cambia el contrato.

### Compatibilidad y riesgos

- Los asks de permisos no cambian.
- Eventos antiguos sin `questions` siguen usando `options` plano.
- El host actual no puede responder preguntas; la mejora garantiza que se **vean todas** y se puedan copiar, pero no
  responder hasta que opencode exponga `question.reply`.
- Orden de `answers` debe coincidir con el orden de `questions`; las preguntas sin responder deben bloquear el envío.
- El SSE solo transporta el ask; los límites evitan crecer sin control.

### Fuera de alcance

- Respuestas libres si el host no las soporta.
- Persistir preguntas entre reinicios (hoy el ask vive en memoria y se recupera al arrancar solo si el host lo
  re-emite; las preguntas no se listan como los permisos).

## Archivos a tocar

`src/types.ts`, `src/v2.ts`, `src/store.ts`, `web/panel.ts`, `web/i18n.ts`, `web/index.html` (estilos),
`test/v2.test.ts`, `test/store.test.ts`, `test/panel.test.ts`, `test/e2e/office.spec.ts` (fixture/escenario) y
documentación (`README`, `CHANGELOG`, `docs/ROADMAP.md`).

## Estimación

Media: ~1 sesión de implementación + pruebas. Riesgo bajo/medio, concentrado en el estado de respuestas múltiples y
en la compatibilidad del contrato `options`.

## Autorización

No se ha modificado ningún archivo de código. Para incorporar las mejoras, confirma:

1. Implementar el modelo `questions` completo + render de todas (recomendado).
2. Incluir respuestas libres (`custom`) ahora o dejarlas para otra iteración.
3. Enviar respuestas multi-pregunta solo cuando todas estén contestadas (recomendado) o permitir parciales.


## Implementación (2026-12-05)

- `AskOption`/`AskQuestion` añadidos; `Ask.questions` conserva todas las preguntas y descripciones.
- Mapper y store mapean el array completo con límites (10 preguntas, 12 opciones, 300 caracteres por descripción).
- La UI pinta cada opción una sola vez, con descripción, todas las preguntas y un único **Enviar respuestas**
  deshabilitado hasta contestar todas; las respuestas se envían en orden.
- Fallback sin `question.reply`: todas las preguntas y descripciones visibles; se puede seleccionar por pregunta e
  **Insertar en el mensaje** (se añade al cuadro de orden con el formato `Pregunta: respuesta`) o **Copiar
  respuestas**. Un mensaje normal puede no desbloquear el tool; la terminal sigue siendo la vía fiable.
- Tests: 110 unitarios (mapper, store y panel, incluida la ausencia de duplicados y el payload multi-pregunta) y
  8 E2E (pregunta de dos ítems, descripciones y bloqueo del envío).
