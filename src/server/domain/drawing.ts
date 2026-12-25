import { cleanImage } from '../../lib/image'

type Drawing = { scene: string; svg: string }

// Sketches contain their images twice, in the scene and in the preview. They get the same treatment
// as uploads. Images that cannot be read stay, so that no sketch loses a part.
const embedded = /(data:image\/(?:png|jpe?g|webp|gif);base64,)([a-z0-9+/]+=*)/gi
const clean = (text: string) =>
  text.replace(embedded, (all: string, start: string, content: string) => {
    const image = cleanImage(Buffer.from(content, 'base64'))
    return image ? start + Buffer.from(image.data).toString('base64') : all
  })
export const cleanDrawing = ({ scene, svg }: Drawing): Drawing => ({
  scene: clean(scene),
  svg: clean(svg),
})
export const drawingSize = ({ scene, svg }: Drawing) =>
  Buffer.byteLength(scene) + Buffer.byteLength(svg)
