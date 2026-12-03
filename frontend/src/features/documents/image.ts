/**
 * Reduz a imagem no navegador antes de enviar (logo e assinatura não precisam de alta resolução)
 * e devolve uma data URL PNG, que mantém o fundo transparente.
 */
export async function resizeImage(file: File, maxWidth: number, maxHeight: number): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Escolha uma imagem PNG, JPG ou WebP');
  }
  if (file.size > 15 * 1024 * 1024) throw new Error('Imagem grande demais (máximo de 15 MB)');

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Não foi possível ler a imagem');
  });
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível processar a imagem');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let dataUrl = canvas.toDataURL('image/png');
  // Fotos grandes ficam pesadas em PNG: usa JPG quando a imagem original não tem transparência.
  if (dataUrl.length > 600_000 && file.type === 'image/jpeg') dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  if (dataUrl.length > 680_000) throw new Error('A imagem ficou grande demais. Tente uma versão mais simples.');
  return dataUrl;
}
