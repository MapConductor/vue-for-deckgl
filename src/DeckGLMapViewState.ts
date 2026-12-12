import {
  DeckGLMapViewState,
  type DeckGLMapViewStateInterface,
  type DeckGLMapViewStateParams,
} from '@mapconductor/js-for-deckgl';

/**
 * Creates the view state for a `<DeckGLMapView>`. The Vue counterpart of
 * react-for-deckgl's `useDeckGLMapViewState`: call it once in `setup()`.
 *
 * The state is a plain object on purpose. Keep it out of `ref()` /
 * `reactive()` (a deep proxy would wrap the map controller it holds); to
 * follow the camera, use `@camera-move-end` or read `state.cameraPosition`
 * in a handler.
 */
export function useDeckGLMapViewState(params: DeckGLMapViewStateParams = {}): DeckGLMapViewStateInterface {
  return new DeckGLMapViewState(params);
}
