"""How far away is everything in the video? One small depth picture per frame -> raw.npy (near = large). Needs torch, transformers, ffmpeg."""
import subprocess, sys, time, numpy as np, torch
from safetensors.torch import load_file
from transformers import DepthAnythingConfig, DepthAnythingForDepthEstimation
cfg = DepthAnythingConfig(backbone_config=dict(model_type='dinov2', hidden_size=384, num_hidden_layers=12, num_attention_heads=6, mlp_ratio=4, image_size=518, patch_size=14, out_features=['stage3', 'stage6', 'stage9', 'stage12'], reshape_hidden_states=False, apply_layernorm=True),
    patch_size=14, reassemble_hidden_size=384, neck_hidden_sizes=[48, 96, 192, 384], reassemble_factors=[4, 2, 1, .5], fusion_hidden_size=64, head_in_index=-1, head_hidden_size=32)
net = DepthAnythingForDepthEstimation(cfg); names = lambda k: k.replace('attention.attention.query', 'attention.q_proj').replace('attention.attention.key', 'attention.k_proj').replace('attention.attention.value', 'attention.v_proj').replace('attention.output.dense', 'attention.o_proj')      # the file uses the older names
print(net.load_state_dict({names(k): v for k, v in load_file('model/model.safetensors').items()}, strict=True)); net = net.cuda().eval().half()
W, H, B = 924, 518, 12; mean = torch.tensor([.485, .456, .406]).cuda().view(1, 3, 1, 1); std = torch.tensor([.229, .224, .225]).cuda().view(1, 3, 1, 1)
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', '../website/background-cutout.mp4', '-vf', f'crop=1920:1080:0:0,scale={W}:{H}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, bufsize=W * H * 36)
out, began, n = [], time.time(), W * H * 3
with torch.inference_mode():
    while True:
        b = p.stdout.read(n * B); k = len(b) // n
        if not k: break
        x = torch.from_numpy(np.frombuffer(b[:k * n], np.uint8).reshape(k, H, W, 3).copy()).cuda().permute(0, 3, 1, 2).float() / 255; d = net(((x - mean) / std).half()).predicted_depth.float()
        out.append(torch.nn.functional.interpolate(d[:, None], (108, 192), mode='area')[:, 0].half().cpu().numpy())
        if len(out) % 40 == 0: print(len(out) * B, f'{time.time() - began:.0f}s', flush=True)
out = np.concatenate(out); np.save('raw.npy', out); print(out.shape, out.min(), out.max())
