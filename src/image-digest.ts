import { type IImageDigest, ImageVerificationError } from '@pragmatic-tech-ai/pragmatic-release-toolkit'

/**
 * An image reference that names no content digest, so no signature can be checked against it. It is an image verification
 * failure, so every path that shows one (installs, rollouts, environment bring-up) names the image instead of masking it.
 */
export class TagReferenceError extends ImageVerificationError
{
    private static readonly Prefix = 'Image '
    private static readonly Suffix = ' is not pinned by digest'
    private static readonly Reason = 'not pinned by digest'
    private static readonly TagErrorName = 'TagReferenceError'

    public constructor(imageRef: string)
    {
        super(imageRef, TagReferenceError.Reason)
        this.message = TagReferenceError.Prefix + imageRef + TagReferenceError.Suffix
        this.name = TagReferenceError.TagErrorName
    }
}

/**
 * Reads an image's digest from its registry reference (`…@sha256:<64 hex>`): the index digest a release names. It needs no
 * docker, so it serves a control plane that runs no containers; a tag reference is refused, never resolved.
 */
export class RegistryRefImageDigest implements IImageDigest
{
    private static readonly ByDigest = /@(sha256:[0-9a-f]{64})$/

    public async Of(imageRef: string): Promise<string>
    {
        const match = RegistryRefImageDigest.ByDigest.exec(imageRef)
        if (match === null)
        {
            throw new TagReferenceError(imageRef)
        }
        return match[1]
    }
}
