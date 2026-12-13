"""The PRODUCTION ball model (ball_run1) exported at 384 for the TRACK crop (owner 2026-12-13, ball step 1): on a 0.6-frame crop
of the 640×360 video a 384 input keeps the native pixel scale (the ball does not shrink) at ~1/3 of the 640 run's time ->
8-bit (block 32, as production) -> C:\rfdetr_work\ball384\ball_rfdetr_384_gpu.onnx (NOT shipped until measured)"""
import onnx, os
from rfdetr import RFDETRNano
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer, DefaultWeightOnlyQuantConfig
EXP = r'C:\rfdetr_work\ball384'; OUT = os.path.join(EXP, 'ball_rfdetr_384_gpu.onnx')
if not any(f.endswith('.onnx') and 'gpu' not in f for f in os.listdir(EXP) if os.path.isdir(EXP)) if os.path.isdir(EXP) else True:
    RFDETRNano(pretrain_weights=r'C:\rfdetr_work\ball_run1\checkpoint_best_total.pth', resolution=384, num_classes=1).export(output_dir=EXP)
src = next(os.path.join(EXP, f) for f in os.listdir(EXP) if f.endswith('.onnx') and 'gpu' not in f)
q = MatMulNBitsQuantizer(onnx.load(src), algo_config=DefaultWeightOnlyQuantConfig(block_size=32, is_symmetric=True, bits=8))
q.process(); q.model.save_model_to_file(OUT, use_external_data_format=False)
print('nbits8', round(os.path.getsize(OUT) / 1e6, 1), 'MB')
