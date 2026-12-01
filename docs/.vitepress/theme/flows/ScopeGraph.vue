<!--
  Router scope, as a picture: each folder is a box inside its parent's, with its endpoints as
  chips inside it. A parent folder, the `$childId/` folder of the Router scope page's example
  and a second folder beside it, `other/`. It goes through what the example's files declare, in
  the order NestJS runs it for a request, with the provider last, showing each one among the
  rest of its file's. For each one it tints the box (or the chip) that declares it, with
  everything inside it, in its color (the colors of `Owner.vue`). It plays by itself while it
  is on screen, stops while the pointer or the keyboard is on it, and only moves when asked
  where a reader prefers less motion: each name is a button. A page wraps it in
  `<llm-exclude>`: the Markdown copy has the page's own lists instead.
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

/** The example's files, each with what it declares. */
const files = [
  {
    at: 'parent',
    file: 'parent/router.ts',
    declares: [
      { name: 'ParentMiddleware', option: 'middleware' },
      { name: 'ParentGuard', option: 'guards' },
      { name: 'ParentInterceptor', option: 'interceptors' },
      { name: 'ParentStore', option: 'context.inject' },
    ],
  },
  {
    at: 'child',
    file: 'parent/$childId/router.ts',
    declares: [
      { name: 'ChildMiddleware', option: 'middleware' },
      { name: 'ChildGuard', option: 'guards' },
      { name: 'ChildInterceptor', option: 'interceptors' },
    ],
  },
  {
    at: 'endpoint',
    file: 'parent/$childId/edit.endpoint.ts',
    declares: [{ name: 'EndpointGuard', option: 'guards' }],
  },
];

/**
 * The steps, as `[file, declaration]`, in the order NestJS runs them for a request: middleware
 * from the outer router in, then guards, then interceptors, and the provider last.
 */
const steps = [
  [0, 0], // ParentMiddleware
  [1, 0], // ChildMiddleware
  [0, 1], // ParentGuard
  [1, 1], // ChildGuard
  [2, 0], // EndpointGuard
  [0, 2], // ParentInterceptor
  [1, 2], // ChildInterceptor
  [0, 3], // ParentStore
].map(([f, d]) => ({ f, d, ...files[f].declares[d] }));

/** What each box and chip sits in: a step at one of these reaches it. */
const within = {
  parent: ['parent'],
  child: ['parent', 'child'],
  other: ['parent'],
  endpoint: ['parent', 'child', 'endpoint'],
  view: ['parent', 'child'],
  list: ['parent'],
  create: ['parent'],
};

/** How long each step stays, in milliseconds. */
const STEP_MS = 2800;

const current = ref(0);
const step = computed(() => steps[current.value]);
const file = computed(() => files[step.value.f]);

/** `lit` when the current step reaches `id`, `declares` when `id` is where it is declared. */
const state = (id) => ({
  lit: within[id].includes(file.value.at),
  declares: id === file.value.at,
});

const root = ref(null);
const held = ref(false);
const visible = ref(false);
const reduced = ref(false);
let timer;
let observer;

function play() {
  clearInterval(timer);
  if (reduced.value) {
    return;
  }
  timer = setInterval(() => {
    if (visible.value && !held.value) {
      current.value = (current.value + 1) % steps.length;
    }
  }, STEP_MS);
}

function show(f, d) {
  current.value = steps.findIndex((one) => one.f === f && one.d === d);
  play();
}

onMounted(() => {
  reduced.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  observer = new IntersectionObserver(([entry]) => {
    visible.value = entry.isIntersecting;
  });
  observer.observe(root.value);
  play();
});

onBeforeUnmount(() => {
  clearInterval(timer);
  observer?.disconnect();
});
</script>

<template>
  <figure
    ref="root"
    class="scope"
    :class="file.at"
    aria-label="Router scope: what a router or an endpoint declares, and the folders it reaches"
    @mouseenter="held = true"
    @mouseleave="held = false"
    @focusin="held = true"
    @focusout="held = false"
  >
    <figcaption class="caption">
      <!-- Every file's list, stacked in one place: the caption is as tall as the longest. -->
      <div
        v-for="(one, f) in files"
        :key="one.file"
        class="for-file"
        :class="{ on: f === step.f }"
        :aria-hidden="f !== step.f"
      >
        <span class="file">{{ one.file }}</span>
        <span class="items">
          <button
            v-for="(item, d) in one.declares"
            :key="item.name"
            type="button"
            class="artifact"
            :class="{ on: f === step.f && d === step.d }"
            :aria-pressed="f === step.f && d === step.d"
            :tabindex="f === step.f ? 0 : -1"
            @click="show(f, d)"
          >
            {{ item.name }}<span class="option">{{ item.option }}</span>
          </button>
        </span>
      </div>
    </figcaption>

    <div class="box" :class="state('parent')" aria-hidden="true">
      <span class="folder">parent/</span>
      <div class="inside">
        <div class="box" :class="state('child')">
          <span class="folder">$childId/</span>
          <div class="inside">
            <span class="chip" :class="state('endpoint')">edit.endpoint.ts</span>
            <span class="chip" :class="state('view')">view.endpoint.ts</span>
          </div>
        </div>
        <div class="box" :class="state('other')">
          <span class="folder">other/</span>
          <div class="inside">
            <span class="chip" :class="state('list')">list.endpoint.ts</span>
            <span class="chip" :class="state('create')">create.endpoint.ts</span>
          </div>
        </div>
      </div>
    </div>
  </figure>
</template>

<style scoped>
/* The colors of `Owner.vue`: the figure takes the one of where the step is declared. */
.parent {
  --tone-soft: var(--vp-c-indigo-soft);
  --tone: var(--vp-c-indigo-1);
}

.child {
  --tone-soft: var(--vp-c-green-soft);
  --tone: var(--vp-c-green-1);
}

.endpoint {
  --tone-soft: var(--vp-c-brand-soft);
  --tone: var(--vp-c-brand-1);
}

.scope {
  margin: 24px 0;
  padding: 18px 20px 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}

.caption {
  display: grid;
  margin-bottom: 14px;
}

.for-file {
  grid-area: 1 / 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  visibility: hidden;
}

.for-file.on {
  visibility: visible;
}

.file {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  line-height: 18px;
  color: var(--vp-c-text-2);
}

.items {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
}

.artifact {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 0;
  font-family: var(--vp-font-family-mono);
  font-size: 15px;
  line-height: 26px;
  font-weight: 600;
  color: var(--vp-c-text-3);
  transition: color 0.3s;
}

.artifact:hover,
.artifact.on {
  color: var(--tone);
}

.option {
  font-size: 11px;
  font-weight: 400;
  color: var(--vp-c-text-3);
}

/*
 * A box and a chip take the figure's color (`--tone`), not their own: what lights them is where
 * the step is declared. Only that one is filled, so a scope reads as one tinted area, the boxes
 * inside it outlined in its color.
 */
.box,
.chip {
  border: 1px solid var(--vp-c-divider);
  transition:
    border-color 0.3s,
    background-color 0.3s,
    color 0.3s;
}

.box {
  padding: 8px 10px 10px;
  border-radius: 10px;
}

.chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  line-height: 20px;
  color: var(--vp-c-text-3);
  background: var(--vp-c-bg);
}

.box.lit,
.chip.lit {
  border-color: var(--tone);
}

.box.declares {
  background: var(--tone-soft);
}

/* The chip that declares the step: a ring around it, on top of being reached. */
.chip.declares {
  box-shadow:
    0 0 0 2px var(--vp-c-bg-soft),
    0 0 0 4px var(--tone);
}

.chip.lit {
  border-color: transparent;
  background: var(--tone);
  color: var(--vp-c-bg);
  font-weight: 600;
}

.folder {
  display: block;
  margin-bottom: 8px;
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  line-height: 16px;
  color: var(--vp-c-text-3);
  transition: color 0.3s;
}

.box.lit > .folder {
  color: var(--tone);
}

.box.declares > .folder {
  font-weight: 600;
}

.inside {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.inside > .box {
  flex: 1 1 180px;
}

/* A folder's endpoints, one under another. */
.box .box > .inside {
  flex-direction: column;
  align-items: flex-start;
}
</style>
