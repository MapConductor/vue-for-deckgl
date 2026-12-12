import {
  defineComponent,
  h,
  onBeforeUnmount,
  onBeforeUpdate,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  watch,
  type PropType,
} from 'vue';
import {
  MapViewScope,
  MarkerAnimationLayer,
  MapAttributionOverlay,
  InfoBubbleOverlay,
  createMapContextValue,
  mapViewBaseProps,
  provideMapContext,
  provideMapServiceRegistry,
  provideMapViewScope,
  type DefaultSlot,
  type InfoBubbleEntry,
  type MapViewBaseProps,
  type SdkComponent,
} from '@mapconductor/js-sdk-vue';
import {
  useMapViewStyle,
  useCameraRestriction,
  useMapUISettings,
  usePolylineTilingOptions,
  useCircleTilingOptions,
  useMarkerRenderingSupport,
} from '@mapconductor/js-sdk-vue/internal';
import {
  MarkerTilingOptions,
  PolylineTilingOptions,
  CircleTilingOptions,
  mapViewStateInternal,
  type GeoPoint,
  type GeoRectBounds,
  type MapCameraPosition,
  type MarkerAnimationOverlayEntry,
  type OverlayCollector,
  markerIconExtentPx,
} from '@mapconductor/js-sdk-core';
import {
  DeckGLProvider,
  type DeckGLConfig,
  type DeckGLControllerOptions,
  type DeckGLMapViewController,
  type DeckGLMapViewStateInterface,
} from '@mapconductor/js-for-deckgl';

/**
 * Props of `<DeckGLMapView>`. Same names and meaning as react-for-deckgl's
 * `DeckGLMapViewProps`, except that `class` and `style` (attributes) go on the
 * map element instead of `className` / `containerStyle`, and the children are
 * the default slot.
 */
export interface DeckGLMapViewProps extends MapViewBaseProps<DeckGLMapViewStateInterface> {
  maxZoom?: number;
  minZoom?: number;
  /** Restricts panning/zooming so the viewport cannot leave this rectangle. */
  restrictBounds?: GeoRectBounds;
  options?: Partial<DeckGLControllerOptions>;
  onError?: (error: Error) => void;
  markerTilingOptions?: MarkerTilingOptions;
  /**
   * When to draw polylines as raster tiles ({@link PolylineTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the polylines are
   * handed to the map.
   */
  polylineTilingOptions?: PolylineTilingOptions;
  /**
   * When to draw circles as raster tiles ({@link CircleTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the circles are
   * handed to the map.
   */
  circleTilingOptions?: CircleTilingOptions;
}

const containerStyle = {
  position: 'relative',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
} as const;
const animationLayer = { position: 'absolute', inset: 0, zIndex: 650, pointerEvents: 'none' } as const;
const bubbleLayer = {
  position: 'absolute',
  inset: 0,
  zIndex: 750,
  pointerEvents: 'none',
  overflow: 'hidden',
} as const;

/**
 * deck.gl map view. Port of react-for-deckgl's `DeckGLMapView`: the map and
 * its controller come from js-for-deckgl; this file only wires them to Vue,
 * with the same steps in the same order as the React view.
 *
 * Unlike the other providers, deck.gl draws into the outer element itself
 * (the overlays are its children), and the map is created again when
 * `markerTilingOptions`, `maxZoom`, `minZoom`, `options` or the design id
 * change, as the React view's effect dependencies say.
 */
export const DeckGLMapView = defineComponent({
  name: 'DeckGLMapView',
  props: {
    ...mapViewBaseProps<DeckGLMapViewStateInterface>(),
    maxZoom: Number,
    minZoom: Number,
    restrictBounds: Object as PropType<GeoRectBounds>,
    options: Object as PropType<Partial<DeckGLControllerOptions>>,
    onError: Function as PropType<(error: Error) => void>,
    markerTilingOptions: Object as PropType<MarkerTilingOptions>,
    polylineTilingOptions: Object as PropType<PolylineTilingOptions>,
    circleTilingOptions: Object as PropType<CircleTilingOptions>,
  },
  setup(props, { slots }) {
    // The view owns its state for its lifetime. Unwrapped: the controller and
    // listeners need the object.
    const state = toRaw(props.state);

    const container = ref<HTMLDivElement | null>(null);
    const provider = new DeckGLProvider();
    const scope = new MapViewScope();
    const controller = shallowRef<DeckGLMapViewController | null>(null);
    const typedController = shallowRef<DeckGLMapViewController | null>(null);
    const bubbleEntries = shallowRef<InfoBubbleEntry[]>([]);
    const animationEntries = shallowRef<MarkerAnimationOverlayEntry[]>([]);
    const cameraTick = shallowRef(0);
    // The React effect depends on `state.mapDesignType.id`, read when the view
    // renders. The state is a plain object, so it is read the same way here:
    // before each update of this view.
    const designId = shallowRef(state.mapDesignType.id);
    onBeforeUpdate(() => {
      designId.value = state.mapDesignType.id;
    });

    const context = createMapContextValue({ controller: null, isReady: false, isLoaded: false, state });
    provideMapContext(context);
    provideMapViewScope(scope);
    provideMapServiceRegistry(state.serviceRegistry);

    // 地図の見た目。何が起きるかはこのバックエンドが宣言した能力で決まる。
    useMapViewStyle(state, controller, () => props.mapStyle, () => props.onStyleDiagnostics);

    // The React view's map effect: creates the map, returns its cleanup.
    const createMap = (): (() => void) | undefined => {
      if (!container.value) return undefined;
      let cancelled = false;
      const bridgeUnsubs: (() => void)[] = [];
      context.isReady = false;
      context.isLoaded = false;

      const config: DeckGLConfig = {
        container: container.value,
        initCameraPosition: state.cameraPosition,
        mapDesignType: state.mapDesignType,
        maxZoom: props.maxZoom,
        minZoom: props.minZoom,
        restrictBounds: props.restrictBounds,
        markerTilingOptions: props.markerTilingOptions,
        polylineTilingOptions: props.polylineTilingOptions,
        circleTilingOptions: props.circleTilingOptions,
        options: props.options,
      };

      provider.initialize(config).then((rawController) => {
        if (cancelled) return;
        const ctrl = rawController as DeckGLMapViewController;
        typedController.value = ctrl;
        mapViewStateInternal(state).setController(ctrl);
        // A design change re-creates the map (designId is watched below), as the
        // React view's effect does when it re-renders with a new design id.
        mapViewStateInternal(state).setMapDesignTypeChangeListener(() => {
          designId.value = state.mapDesignType.id;
          cameraTick.value++;
        });
        mapViewStateInternal(state).setCameraPositionChangeListener(() => {
          cameraTick.value++;
        });
        controller.value = ctrl;
        context.controller = ctrl;

        ctrl.setCameraMoveStartListener((camera: MapCameraPosition) => {
          mapViewStateInternal(state).updateCameraPosition(camera);
          props.onCameraMoveStart?.(camera);
        });
        ctrl.setCameraMoveListener((camera: MapCameraPosition) => {
          mapViewStateInternal(state).updateCameraPosition(camera);
          props.onCameraMove?.(camera);
          cameraTick.value++;
        });
        ctrl.setCameraMoveEndListener((camera: MapCameraPosition) => {
          mapViewStateInternal(state).updateCameraPosition(camera);
          props.onCameraMoveEnd?.(camera);
          cameraTick.value++;
        });
        ctrl.setMapClickListener((point: GeoPoint) => props.onMapClick?.(point));
        ctrl.setMapLongClickListener((point: GeoPoint) => props.onMapLongClick?.(point));
        ctrl.setMapInitializedListener(() => {
          // 地図が出来た時点の実カメラ（visibleRegion 込み）を state へ流し込む。
          // これで `mapViewState.cameraPosition` が最初から権威ある値になり、
          // 拡張モジュールが初回から `visibleRegion.bounds` を読める。
          const initial = typedController.value?.getCameraPosition() ?? null;
          if (initial) mapViewStateInternal(state).updateCameraPosition(initial);
          context.isLoaded = true;
          props.onMapLoaded?.(state);
        });

        const registry = scope.buildRegistry();
        for (const overlay of registry.getAll()) {
          bridgeUnsubs.push(overlay.subscribe((data) => {
            overlay.render(data, ctrl).catch(console.error);
          }));
        }

        bridgeUnsubs.push(scope.bubbleCollector.subscribe((entries) => {
          bubbleEntries.value = Array.from(entries.values());
        }));

        ctrl.setMarkerAnimationOverlayHost(scope.markerAnimationStore.start);
        bridgeUnsubs.push(() => ctrl.setMarkerAnimationOverlayHost(null));
        bridgeUnsubs.push(scope.markerAnimationStore.subscribe((entries) => {
          animationEntries.value = entries;
        }));

        const capable = ctrl as unknown as Record<string, (state: never) => unknown>;
        const setupUpdateHandler = <S extends { id: string }>(
          collector: OverlayCollector<S>,
          hasMethod: string,
          updateMethod: string,
          onUpdated?: () => void,
        ) => {
          collector.setUpdateHandler((nextState) => {
            if ((capable[hasMethod] as (value: S) => boolean)?.(nextState)) {
              void (capable[updateMethod] as (value: S) => Promise<void>)?.(nextState);
              onUpdated?.();
            }
          });
          bridgeUnsubs.push(() => collector.setUpdateHandler(null));
        };

        setupUpdateHandler(scope.markerCollector, 'hasMarker', 'updateMarker', () => {
          cameraTick.value++;
        });
        setupUpdateHandler(scope.circleCollector, 'hasCircle', 'updateCircle');
        setupUpdateHandler(scope.polylineCollector, 'hasPolyline', 'updatePolyline');
        setupUpdateHandler(scope.polygonCollector, 'hasPolygon', 'updatePolygon');
        setupUpdateHandler(scope.groundImageCollector, 'hasGroundImage', 'updateGroundImage');
        setupUpdateHandler(scope.rasterLayerCollector, 'hasRasterLayer', 'updateRasterLayer');
        context.isReady = true;
      }).catch((reason: unknown) => {
        if (cancelled) return;
        const error = reason instanceof Error ? reason : new Error(String(reason));
        console.error('Failed to initialize deck.gl:', error);
        props.onError?.(error);
      });

      return () => {
        cancelled = true;
        mapViewStateInternal(state).setMapDesignTypeChangeListener(null);
        mapViewStateInternal(state).setCameraPositionChangeListener(null);
        mapViewStateInternal(state).setController(null);
        typedController.value = null;
        bridgeUnsubs.forEach((unsubscribe) => unsubscribe());
        bridgeUnsubs.length = 0;
        provider.destroy();
      };
    };

    let disposeMap: (() => void) | undefined;
    onMounted(() => {
      disposeMap = createMap();
    });
    watch(
      [() => props.markerTilingOptions, () => props.maxZoom, () => props.minZoom, () => props.options, designId],
      () => {
        disposeMap?.();
        disposeMap = createMap();
      },
      // Before the slot's overlays update in the same pass: they are then handed
      // to the new map only, not first to the one being torn down.
      { flush: 'sync' },
    );
    onBeforeUnmount(() => {
      disposeMap?.();
      disposeMap = undefined;
    });

    useMapUISettings(state, controller);
    usePolylineTilingOptions(controller, () => props.polylineTilingOptions);
    useCircleTilingOptions(controller, () => props.circleTilingOptions);
    // マップ生成時 config だけでなく、prop の変化にも追随させる（android-sdk 相当）。
    useCameraRestriction(controller, () => ({
      cameraRestriction: props.cameraRestriction,
      restrictBounds: props.restrictBounds,
      minZoom: props.minZoom,
      maxZoom: props.maxZoom,
    }));

    // マーカー描画 capability をこのマップのサービスレジストリへ登録する。
    useMarkerRenderingSupport(state, scope, controller);

    // Everything that moves with the camera, in a component of its own, so a
    // camera tick re-renders only this part and leaves the app's slot alone.
    const CameraOverlays = defineComponent({
      name: 'DeckGLCameraOverlays',
      setup() {
        return () => {
          void cameraTick.value;
          const typed = typedController.value;
          return [
            h(MapAttributionOverlay, {
              scope,
              camera: state.cameraPosition,
              designAttributionRules: state.mapDesignType.attributionRules,
            }),
            animationEntries.value.length > 0 && typed
              ? h('div', { style: animationLayer }, [
                  h(MarkerAnimationLayer, {
                    entries: animationEntries.value,
                    resolveScreenOffset: (entry) => typed.holder.toScreenOffset(entry.state.position),
                  }),
                ])
              : null,
            bubbleEntries.value.length > 0 && typed
              ? h('div', { style: bubbleLayer }, bubbleEntries.value.map((entry) => {
                  const icon = entry.icon;
                  return h(
                    InfoBubbleOverlay,
                    {
                      key: entry.id,
                      positionOffset: typed.holder.toScreenOffset(entry.positionProvider()),
                      iconSize: markerIconExtentPx(icon),
                      iconOffset: icon ? icon.anchor : { x: 0.5, y: 0.5 },
                      infoAnchorOffset: icon ? icon.infoAnchor : { x: 0.5, y: 0.5 },
                      tailOffset: entry.tailOffset,
                      bubbleStyle: { pointerEvents: 'auto' },
                    },
                    { default: () => [entry.content()] },
                  );
                }))
              : null,
          ];
        };
      },
    });

    // deck.gl draws into this element, so the overlays (and the slot, which
    // renders nothing visible) sit inside it, as in the React view.
    return () =>
      h('div', { ref: container, style: containerStyle }, [
        h(CameraOverlays),
        slots.default?.(),
      ]);
  },
}) as unknown as SdkComponent<DeckGLMapViewProps, DefaultSlot>;
