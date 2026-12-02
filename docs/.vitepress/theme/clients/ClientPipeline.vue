<script setup>
// How an endpoint becomes a generated client, and the app's own OpenAPI document, top to bottom:
// the steps both share span the two lanes, then the schemas go to the app's document on the left
// and to each client's on the right. Each step names the library that does it.
const shared = [
  {
    name: 'Your endpoint',
    by: 'Zod',
    detail: 'Its path, query, headers, input and output schemas.',
  },
  {
    name: 'Each schema as JSON Schema',
    by: 'zod-openapi',
    detail: 'A component for each schema with a .meta({ id }).',
  },
];
const app = {
  name: "Your app's document",
  by: '@nestjs/swagger',
  detail: 'What you serve, if you serve one, with your controllers.',
};
const client = [
  {
    name: "Each client's document",
    by: 'nestjs-endpoints',
    detail: "The client's endpoints, as an OpenAPI 3.1 document.",
  },
  {
    name: 'Read by Kubb',
    by: '@kubb/adapter-oas',
    detail: "Into the nodes Kubb's plugins print from.",
  },
  {
    name: 'Types, requests and hooks',
    by: "Kubb's plugins",
    detail: 'plugin-ts, plugin-fetch or plugin-axios, plugin-react-query.',
  },
  {
    name: 'Your client',
    by: 'nestjs-endpoints',
    detail: 'The file you import, with the namespaced client.',
  },
];

// Grid rows: a step, then the arrow to the next. The fork's arrows are in the row after the last
// shared step, and both lanes start in the row after them.
const stepRow = (index) => 2 * index + 1;
const fork = stepRow(shared.length) - 1;
const laneRow = (index) => fork + 1 + 2 * index;
</script>

<template>
  <figure class="client-pipeline">
    <ol
      class="steps"
      aria-label="How an endpoint becomes a generated client and an OpenAPI document"
    >
      <template v-for="(step, index) in shared" :key="step.name">
        <li class="step both" :style="{ gridRow: stepRow(index) }">
          <p class="name">{{ step.name }}</p>
          <p class="by">{{ step.by }}</p>
          <p class="detail">{{ step.detail }}</p>
        </li>
        <span
          v-if="index < shared.length - 1"
          class="arrow both"
          aria-hidden="true"
          :style="{ gridRow: stepRow(index) + 1 }"
          >↓</span
        >
      </template>
      <span class="arrow left" aria-hidden="true" :style="{ gridRow: fork }">↙</span>
      <span class="arrow right" aria-hidden="true" :style="{ gridRow: fork }">↘</span>
      <li class="step left own" :style="{ gridRow: laneRow(0) }">
        <p class="name">{{ app.name }}</p>
        <p class="by">{{ app.by }}</p>
        <p class="detail">{{ app.detail }}</p>
      </li>
      <template v-for="(step, index) in client" :key="step.name">
        <li class="step right" :style="{ gridRow: laneRow(index) }">
          <p class="name">{{ step.name }}</p>
          <p class="by">{{ step.by }}</p>
          <p class="detail">{{ step.detail }}</p>
        </li>
        <span
          v-if="index < client.length - 1"
          class="arrow right"
          aria-hidden="true"
          :style="{ gridRow: laneRow(index) + 1 }"
          >↓</span
        >
      </template>
    </ol>
    <figcaption>
      The same JSON Schema in both: each client's document has the operations your app's has of its
      endpoints.
    </figcaption>
  </figure>
</template>

<style scoped>
.client-pipeline {
  margin: 24px 0;
}

.steps {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.both {
  grid-column: 1 / -1;
}

.left {
  grid-column: 1;
}

.right {
  grid-column: 2;
}

p {
  margin: 0;
}

.step {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
}

/* The steps both lanes share are as wide as one lane, between them. */
.step.both {
  justify-self: center;
  width: calc(50% - 8px);
}

/* The app's own document: not a step toward a client. */
.step.own {
  border-color: transparent;
  background: var(--vp-c-default-soft);
}

.name {
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.by {
  margin-top: 2px;
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  line-height: 18px;
  color: var(--vp-c-brand-1);
}

.detail {
  margin-top: 2px;
  font-size: 13px;
  line-height: 18px;
  color: var(--vp-c-text-2);
}

.arrow {
  justify-self: center;
  padding: 2px 0;
  font-size: 16px;
  line-height: 20px;
  color: var(--vp-c-text-3);
}

figcaption {
  margin-top: 16px;
  font-size: 13px;
  line-height: 18px;
  color: var(--vp-c-text-2);
}

@media (max-width: 480px) {
  .steps {
    column-gap: 8px;
  }

  .step {
    padding: 8px;
  }

  .step.both {
    width: 100%;
  }

  .name {
    font-size: 13px;
    line-height: 18px;
  }

  .detail {
    font-size: 12px;
    line-height: 16px;
  }
}
</style>
