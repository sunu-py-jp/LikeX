export { openOfficePackage, openOfficePackageMetadata, createOfficePackageFromParts, detectOfficeContainer, OFFICE_PACKAGE_LIMITS, OFFICE_PACKAGE_METADATA_LIMITS,
  officeXml, readOfficeRelationships, resolveOfficePart, createOfficeConnectorGeometry,
  readOfficeConnectorShapeTag, readOfficeConnectorCornerRadiusRatio, getOfficePresetConnectorPort, createOfficeElbowConnectorGeometry,
  readOfficeElbowConnectorEndpoints, readOfficeBentConnector, createOfficeBentConnector } from "./core";
export type { OfficePackageArchive, OfficePackageParts, OfficeContainerKind, OfficePackageInput, OfficePackageMetadataInput, OfficePackageSignal,
  OfficePackageBlob, OfficeXmlNode, OfficeRelationship } from "./core";
