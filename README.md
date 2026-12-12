# @mapconductor/vue-for-deckgl

deck.gl provider for the MapConductor Vue SDK. The map logic is
`@mapconductor/js-for-deckgl`; this package adds `<DeckGLMapView>` and `useDeckGLMapViewState()`.

```vue
<script setup lang="ts">
import { createGeoPoint, createMapCameraPosition } from '@mapconductor/js-sdk-core';
import { Marker } from '@mapconductor/js-sdk-vue';
import { DeckGLDesign, DeckGLMapView, useDeckGLMapViewState } from '@mapconductor/vue-for-deckgl';

const center = createGeoPoint({ latitude: 35.681, longitude: 139.767 });
const state = useDeckGLMapViewState({
  mapDesignType: DeckGLDesign.Standard,
  cameraPosition: createMapCameraPosition({ position: center, zoom: 12 }),
});
</script>

<template>
  <DeckGLMapView :state="state" style="height: 400px" @map-loaded="() => console.log('ready')">
    <Marker :position="center" />
  </DeckGLMapView>
</template>
```

Same props as react-for-deckgl's `DeckGLMapView`, except: `class` / `style`
go on the outer element (no `className` / `containerStyle`), callbacks can be
written as `@map-click`, `@camera-move-end`, ..., and the children are the
default slot. A full example is in `../examples/basic` (`?provider=deckgl`).
