<script lang="ts">
  import { presentationOutputSlides, type PresentationDocument } from '@tumblerjs/slides';
  import PresentationSlideView from './PresentationSlideView.svelte';
  let { presentation, includeHidden = true }: { presentation: PresentationDocument; includeHidden?: boolean } = $props();
</script>
<svelte:element this={"style"}>{`@page tumbler-slide { size: ${presentation.width}px ${presentation.height}px; margin: 0; }`}</svelte:element>
{#each presentationOutputSlides(presentation, includeHidden) as slide}
  <section style={`page:tumbler-slide;width:${presentation.width}px;height:${presentation.height}px;break-after:page;overflow:hidden;print-color-adjust:exact`}>
    <PresentationSlideView {presentation} {slide} thumbnail />
  </section>
{/each}
