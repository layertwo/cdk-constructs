import { AssetHashType } from "aws-cdk-lib";
import {
  Architecture,
  AssetCode,
  Code,
  Function,
  FunctionOptions,
  ILayerVersion,
  LayerVersion,
  LayerVersionOptions,
  Runtime,
  RuntimeFamily,
} from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";
import {
  DEFAULT_HASH_EXCLUDES,
  DEFAULT_RUNTIME,
  UvBundling,
  UvBundlingProps,
} from "./uv-bundling";

/** Options for `uvCode`. */
export interface UvCodeProps extends UvBundlingProps {
  /** Directory containing the uv project. */
  readonly rootDir: string;
  /** Extra glob patterns to leave out of the asset hash; added to `DEFAULT_HASH_EXCLUDES`. */
  readonly hashExcludes?: string[];
}

/** Returns Lambda code for a uv project bundled in Docker. */
export function uvCode(props: UvCodeProps): AssetCode {
  const { rootDir, hashExcludes, ...bundling } = props;

  return Code.fromAsset(rootDir, {
    assetHashType: AssetHashType.SOURCE,
    exclude: [...DEFAULT_HASH_EXCLUDES, ...(hashExcludes ?? [])],
    bundling: new UvBundling(bundling),
  });
}

function assertPythonRuntime(runtime: Runtime): void {
  if (runtime.family !== RuntimeFamily.PYTHON) {
    throw new Error("only supports Python runtimes");
  }
}

function assertBundlingAgrees(
  runtime: Runtime,
  architecture: Architecture,
  bundling?: UvBundlingProps,
): void {
  if (bundling?.runtime && bundling.runtime.name !== runtime.name) {
    throw new Error("bundling.runtime must match the function runtime");
  }

  if (bundling?.architecture && bundling.architecture !== architecture) {
    throw new Error(
      "bundling.architecture must match the function architecture",
    );
  }

  if (bundling?.platform && bundling.platform !== architecture.dockerPlatform) {
    throw new Error("bundling.platform must match the function architecture");
  }
}

function assertLayersAgree(
  runtime: Runtime,
  architecture: Architecture,
  layers?: ILayerVersion[],
): void {
  for (const layer of layers ?? []) {
    if (
      layer instanceof UvLayer &&
      (layer.runtime.name !== runtime.name ||
        layer.architecture !== architecture)
    ) {
      throw new Error(
        "UvLayer runtime and architecture must match the function",
      );
    }
  }
}

/** Options for `PythonFunction`. */
export interface PythonFunctionProps extends FunctionOptions {
  /** Directory containing the uv project; it needs a `uv.lock`. */
  readonly rootDir: string;
  /** Python runtime; must belong to the Python family. @default Runtime.PYTHON_3_15 */
  readonly runtime?: Runtime;
  /** Entry file, relative to `rootDir`. @default "index.py" */
  readonly index?: string;
  /** Function name inside `index`. @default "handler" */
  readonly handler?: string;
  /** Extra glob patterns to leave out of the asset hash; added to `DEFAULT_HASH_EXCLUDES`. */
  readonly hashExcludes?: string[];
  /** Bundling options; the runtime and architecture come from the function. */
  readonly bundling?: UvBundlingProps;
}

/** A Lambda Function that packages a uv project built in Docker. */
export class PythonFunction extends Function {
  constructor(scope: Construct, id: string, props: PythonFunctionProps) {
    const {
      rootDir,
      index = "index.py",
      handler = "handler",
      runtime = DEFAULT_RUNTIME,
      hashExcludes,
      bundling,
      ...rest
    } = props;

    assertPythonRuntime(runtime);

    const architecture = rest.architecture ?? Architecture.ARM_64;
    assertBundlingAgrees(runtime, architecture, bundling);
    assertLayersAgree(runtime, architecture, rest.layers);

    super(scope, id, {
      ...rest,
      runtime,
      architecture,
      handler: `${index.replace(/\.py$/, "").replace(/\//g, ".")}.${handler}`,
      code: uvCode({
        ...bundling,
        rootDir,
        runtime,
        architecture,
        hashExcludes,
      }),
    });
  }
}

/** Options for `UvLayer`. */
export interface UvLayerProps extends LayerVersionOptions {
  /** Directory containing the uv project; it needs a `uv.lock`. */
  readonly rootDir: string;
  /** Python runtime; must belong to the Python family. @default Runtime.PYTHON_3_15 */
  readonly runtime?: Runtime;
  /** Target architecture. @default Architecture.ARM_64 */
  readonly architecture?: Architecture;
  /** Extra glob patterns to leave out of the asset hash; added to `DEFAULT_HASH_EXCLUDES`. */
  readonly hashExcludes?: string[];
  /** Bundling options; the runtime and architecture come from the layer. */
  readonly bundling?: UvBundlingProps;
}

/** A Lambda layer that packages a uv project's dependencies under `/opt/python`. */
export class UvLayer extends LayerVersion {
  /** Python runtime the layer was built for. */
  public readonly runtime: Runtime;
  /** Architecture the layer was built for. */
  public readonly architecture: Architecture;

  constructor(scope: Construct, id: string, props: UvLayerProps) {
    const {
      rootDir,
      runtime = DEFAULT_RUNTIME,
      architecture = Architecture.ARM_64,
      hashExcludes,
      bundling,
      ...rest
    } = props;

    assertPythonRuntime(runtime);
    assertBundlingAgrees(runtime, architecture, bundling);

    if (bundling?.command) {
      throw new Error("bundling.command is not supported for layers");
    }

    if (bundling?.targetDir) {
      throw new Error("bundling.targetDir is not supported for layers");
    }

    super(scope, id, {
      ...rest,
      compatibleRuntimes: [runtime],
      compatibleArchitectures: [architecture],
      code: uvCode({
        ...bundling,
        rootDir,
        hashExcludes,
        runtime,
        architecture,
        targetDir: "python",
      }),
    });

    this.runtime = runtime;
    this.architecture = architecture;
  }
}
