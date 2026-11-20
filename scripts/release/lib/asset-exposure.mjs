export const privatePackageMetadataNames = Object.freeze([
  'public/.assetsignore',
  'public/.vite/manifest.json',
]);
export const emptySha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export function classifyPackageAssets(files) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw Error('ASSET_MANIFEST_REQUIRED');
  const publicAssets = [], privateMetadata = [];
  for (const [name, expectedSha256] of Object.entries(files)) {
    if (!name.startsWith('public/')) continue;
    const parts = name.split('/');
    if (parts.some(part => part === '' || part === '..') || name.includes('\\') || name.includes('\0') || !/^[a-f0-9]{64}$/.test(expectedSha256)) {
      throw Error('ASSET_PATH_OR_DIGEST_INVALID');
    }
    const hidden = parts.slice(1).some(part => part.startsWith('.'));
    if (hidden) {
      if (!privatePackageMetadataNames.includes(name)) throw Error('UNKNOWN_HIDDEN_PACKAGE_ASSET');
      privateMetadata.push({path: name, expectedSha256, exposure: 'private-package-metadata'});
    } else {
      publicAssets.push({path: name, expectedSha256, exposure: 'public-http'});
    }
  }
  if (privateMetadata.length !== privatePackageMetadataNames.length) throw Error('REQUIRED_PRIVATE_METADATA_MISSING');
  return {publicAssets, privateMetadata, all: [...publicAssets, ...privateMetadata]};
}

export function checkAssetObservation(asset, http, remote) {
  if (asset?.exposure === 'public-http') {
    return {
      matches: http?.status === 200 && http.actualSha256 === asset.expectedSha256,
      exposureCorrect: http?.status === 200,
      integrityCorrect: http?.actualSha256 === asset.expectedSha256,
    };
  }
  if (asset?.exposure !== 'private-package-metadata' || !privatePackageMetadataNames.includes(asset.path)) throw Error('INVALID_ASSET_CLASSIFICATION');
  const exposureCorrect = http?.status === 404 && http.bodyBytes === 0 && http.actualSha256 === emptySha256;
  const integrityCorrect = remote?.path === asset.path && remote.regular === true && remote.noSymlink === true && remote.stableFile === true && remote.actualSha256 === asset.expectedSha256;
  return {matches: exposureCorrect && integrityCorrect, exposureCorrect, integrityCorrect};
}
