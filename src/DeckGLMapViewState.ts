import { useObservedMapViewState } from '@mapconductor/js-sdk-vue/internal';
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
 * `reactive()` (a deep proxy would wrap the map controller it holds).
 * `state.cameraPosition`, `state.mapDesignType` and `state.uiSettings` are
 * reactive reads all the same: a template that reads one follows the map.
 */
export function useDeckGLMapViewState(params: DeckGLMapViewStateParams = {}): DeckGLMapViewStateInterface {
  return useObservedMapViewState(new DeckGLMapViewState(params));
}
