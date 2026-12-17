/** Is a file in `dir` inside `folder` ('' = root)? */
export function inFolderPath(dir: string, folder: string, recursive: boolean) {
	if (!recursive) return dir === folder;
	return folder === '' || dir === folder || dir.startsWith(folder + '/');
}
