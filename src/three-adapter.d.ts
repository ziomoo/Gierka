import type { Object3D } from 'three';

export interface WheelController {
  update(dt: number, speed: number, targetSteer: number): void;
  readonly steering: number;
}

export function createWheelController(model: Object3D): WheelController;
