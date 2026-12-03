export function propertyWorkspacePaths(ownerId?: string) {
  const home = ownerId ? `/panou/cont/${ownerId}` : "/panou";
  return {
    home,
    profile: `${home}/profil`,
    edit: (id: string) => `${home}/proprietati/${id}`,
    preview: (id: string) =>
      ownerId
        ? `/previzualizare/cont/${ownerId}/${id}`
        : `/previzualizare/${id}`,
  };
}
