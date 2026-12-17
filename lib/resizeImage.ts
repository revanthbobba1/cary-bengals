const MAX_EDGE = 1600

// Shrinks a photo to a JPEG before upload. Redrawing it also drops the file's metadata, including
// where a phone picture was taken, which matters for a public page. Throws for a file the browser
// can't decode (HEIC outside Safari).
export async function resizeToJpeg(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot resize images.')
  // JPEG has no transparency; without this a transparent PNG would turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not convert the image.'))),
      'image/jpeg',
      0.8
    )
  )
}
