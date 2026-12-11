export { openOfficePackage, openOfficePackageMetadata, openOfficePackageReader, createOfficePackageFromParts, detectOfficeContainer, parseXmlStream, OFFICE_PACKAGE_LIMITS, OFFICE_PACKAGE_METADATA_LIMITS,
  officeXml, readOfficeRelationships, resolveOfficePart, createOfficeConnectorGeometry,
  readOfficeConnectorShapeTag, readOfficeConnectorCornerRadiusRatio, getOfficePresetConnectorPort, createOfficeElbowConnectorGeometry,
  readOfficeElbowConnectorEndpoints, readOfficeBentConnector, createOfficeBentConnector, applyOfficeColorTransforms } from "./core";
export type { OfficePackageArchive, OfficePackageStreamingArchive, OfficePackageParts, OfficeContainerKind, OfficePackageInput, OfficePackageMetadataInput, OfficePackageSignal,
  OfficePackageBlob, OfficeXmlNode, OfficeRelationship } from "./core";
