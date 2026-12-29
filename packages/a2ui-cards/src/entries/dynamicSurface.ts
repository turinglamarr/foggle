import { registerDynamicSurface } from '../dynamicSurface/dynamicSurfaceElement.js'

export { FoggleDynamicSurface, dynamicSurfaceTag, registerDynamicSurface, renderDynamicA2uiSurface } from '../dynamicSurface/dynamicSurfaceElement.js'
export {
  validateDynamicA2uiSurface,
  validateDynamicCopyPromptText,
  type DynamicA2uiComponent,
  type DynamicA2uiComponentType,
  type DynamicA2uiCreateSurfaceMessage,
  type DynamicA2uiPresentationLayout,
  type DynamicA2uiSurfaceEnvelope,
  type DynamicA2uiValidationFailureCode,
  type DynamicA2uiValidationResult,
} from '../security/dynamicSurfaceValidator.js'

registerDynamicSurface()
