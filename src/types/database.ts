export type TipoFlujo = "INGRESO" | "GASTO" | "TRANSFERENCIA";
export type TipoCuenta = "CORRIENTE" | "TARJETA_CREDITO" | "EFECTIVO" | "INVERSION";
export type EstadoMov = "PENDIENTE" | "PAGADO";
export type Recurrencia = "RECURRENTE" | "EXTRAORDINARIO" | "TRANSFERENCIA";
export type TipoTope = "FIJO" | "PORCENTAJE" | "REAL";
export type TipoMovInversion = "APORTE" | "GANANCIA" | "RETIRO";

export type Categoria = {
  id: number;
  codigo: string;
  tipo: TipoFlujo;
  grupo: string;
  nombre: string;
  orden: number;
  activa: boolean;
  presupuestable: boolean;
};

export type Cuenta = {
  id: number;
  nombre: string;
  tipo: TipoCuenta;
  banco: string | null;
  ultimos4: string | null;
  dia_facturacion: number | null;
  dia_vencimiento: number | null;
  cuenta_pago_id: number | null;
  activa: boolean;
  saldo_inicial: number;
  saldo_fecha: string | null; // dia en que el banco decia saldo_inicial
};

export type Persona = {
  id: number;
  nombre: string;
  auth_uid: string | null;
  activa: boolean;
};

export type Propiedad = {
  id: number;
  nombre: string;
  activa: boolean;
};

export type Movimiento = {
  id: string;
  fecha_compra: string;
  fecha_caja: string | null;
  categoria_id: number;
  monto: number;
  cuenta_id: number;
  estado: EstadoMov;
  recurrencia: Recurrencia;
  persona_id: number | null;
  propiedad_id: number | null;
  fondo_id: number | null;
  ciclo_id: number | null;
  comentario: string | null;
  origen: string;
  id_externo: string | null;
  creado_por: number | null;
  creado_en: string;
  actualizado_en: string;
};

export type MovimientoInsert = {
  fecha_compra: string;
  fecha_caja: string | null;
  categoria_id: number;
  monto: number;
  cuenta_id: number;
  estado: EstadoMov;
  comentario: string | null;
  origen: string;
  creado_por: number | null;
};

export type MovimientoUpdate = {
  fecha_compra: string;
  fecha_caja: string | null;
  categoria_id: number;
  monto: number;
  cuenta_id: number;
  estado: EstadoMov;
  recurrencia: Recurrencia;
  comentario: string | null;
  actualizado_en: string;
};

// vista v_movimientos: movimientos + campos calculados
export type VMovimiento = Movimiento & {
  periodo_devengado: string;
  periodo_caja: string | null;
  categoria: string;
  grupo: string;
  tipo_flujo: TipoFlujo;
};

// vista v_resumen_mensual
export type VResumenMensual = {
  periodo: string;
  ingreso_recurrente: number;
  ingreso_extraordinario: number;
  fijos: number;
  deudas: number;
  asignacion_personal: number;
  variables: number;
  fondos: number;
  gasto_total: number;
};

export type Presupuesto = {
  id: number;
  periodo: string;
  categoria_id: number;
  tipo: TipoTope;
  valor: number;
};

export type PresupuestoInsert = {
  periodo: string;
  categoria_id: number;
  tipo: TipoTope;
  valor: number;
};

// vista v_presupuesto_mes
export type VPresupuestoMes = {
  periodo: string;
  categoria: string;
  grupo: string;
  tipo: TipoTope;
  valor: number;
  tope: number;
  gastado: number;
};

// vista v_deuda_tarjeta
export type VDeudaTarjeta = {
  tarjeta: string;
  compras: number;
  total_pendiente: number;
};

export type ParticipanteInversion = {
  id: number;
  nombre: string;
  saldo_inicial: number;
  activo: boolean;
  tipo?: "PERSONA" | "META"; // META = plata apartada para algo (ej: Bajo Lalo) que sigue invertida
};

export type MovimientoInversion = {
  id: string;
  fecha: string;
  tipo: TipoMovInversion;
  participante_id: number;
  monto: number;
  porcentaje_aplicado: number | null;
  movimiento_id: string | null;
  comentario: string | null;
  creado_por: number | null;
  creado_en: string;
};

export type MovimientoInversionInsert = {
  fecha: string;
  tipo: TipoMovInversion;
  participante_id: number;
  monto: number;
  porcentaje_aplicado: number | null;
  movimiento_id: string | null;
  comentario: string | null;
  creado_por: number | null;
};

// vista v_inversion_saldos
export type VInversionSaldo = {
  id: number;
  nombre: string;
  saldo_actual: number;
};

export type Fondo = {
  id: number;
  nombre: string;
  aporte_mensual: number;
  saldo_objetivo: number | null;
  saldo_inicial: number;
  categoria_id: number | null;
  activo: boolean;
};

export type TipoMovFondo = "APORTE" | "RETIRO";

export type MovimientoFondo = {
  id: string;
  fecha: string;
  tipo: TipoMovFondo;
  fondo_id: number;
  monto: number;
  movimiento_id: string | null;
  comentario: string | null;
  creado_por: number | null;
  creado_en: string;
};

export type MovimientoFondoInsert = {
  fecha: string;
  tipo: TipoMovFondo;
  fondo_id: number;
  monto: number;
  movimiento_id: string | null;
  comentario: string | null;
  creado_por: number | null;
};

// vista v_fondos_saldos
export type VFondoSaldo = {
  id: number;
  nombre: string;
  saldo_actual: number;
};

export type TipoActivoInversion = "FONDO" | "DEPOSITO" | "ACCIONES" | "TERRENO" | "PROPIEDAD" | "PRESTAMO" | "OTRO";
export type TipoMovActivo = "SALDO_INICIAL" | "APORTE" | "RETIRO" | "TRASPASO" | "VALOR" | "REPARTO";

export type ActivoInversion = {
  id: number;
  nombre: string;
  tipo: TipoActivoInversion;
  comentario: string | null;
  activo: boolean;
  creado_en: string;
};

export type MovActivoInversion = {
  id: string;
  operacion_id: string;
  fecha: string;
  activo_id: number;
  tipo: TipoMovActivo;
  monto: number;
  movimiento_id: string | null;
  comentario: string | null;
  creado_por: number | null;
  creado_en: string;
};

export type MovActivoInversionInsert = Omit<MovActivoInversion, "id" | "creado_en" | "movimiento_id" | "comentario" | "creado_por"> & {
  movimiento_id?: string | null;
  comentario?: string | null;
  creado_por?: number | null;
};

export type CuotaInversion = {
  id: string;
  operacion_id: string;
  fecha: string;
  participante_id: number;
  cuotas: number;
  valor_cuota: number;
  monto: number;
  creado_en: string;
  activo_id: number | null; // null = cuota de la bolsa comun (antes de duenos por inversion)
};

export type TipoCuentaPersonal = "DEBITO" | "CREDITO" | "EFECTIVO";

export type CuentaPersonal = {
  id: number;
  persona_id: number;
  nombre: string;
  tipo: TipoCuentaPersonal;
  banco: string | null;
  ultimos4: string | null;
  dia_facturacion: number | null;
  dia_vencimiento: number | null;
  orden: number;
  activa: boolean;
};

export type CategoriaPersonal = {
  id: number;
  persona_id: number;
  tipo: "GASTO" | "INGRESO";
  nombre: string;
  orden: number;
  activa: boolean;
};

export type MovimientoPersonal = {
  id: string;
  persona_id: number;
  fecha: string;
  categoria_id: number;
  cuenta_id: number | null;
  monto: number;
  estado: EstadoMov;
  fecha_pago: string | null;
  comentario: string | null;
  movimiento_familiar_id: string | null;
  creado_en: string;
  actualizado_en: string;
};

// persona_id lo pone la base de datos (mi_persona_id())
export type MovimientoPersonalInsert = {
  fecha: string;
  categoria_id: number;
  cuenta_id: number | null;
  monto: number;
  estado: EstadoMov;
  fecha_pago: string | null;
  comentario: string | null;
};

// lo que recibe registrar_movimiento: el movimiento + los datos de su efecto
// (a que inversion va un aporte y para quien). "id" lo genera el telefono para
// que un reintento sin señal no lo duplique.
export type RegistroMovimiento = MovimientoInsert & {
  id: string;
  activo_id?: number | null;
  participante_id?: number | null;
};

export type Auditoria = {
  id: number;
  tabla: string;
  registro_id: string;
  accion: "CREAR" | "EDITAR" | "BORRAR";
  persona_id: number | null;
  fecha: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
};

// vista v_saldo_cuentas: saldo real de la cuenta corriente (cuadrado con el banco)
// 17_patrimonio.sql: departamentos, hipotecas, CAE y otros bienes o deudas
export type PatrimonioItem = {
  id: number;
  tipo: "ACTIVO" | "DEUDA";
  clase: "PROPIEDAD" | "HIPOTECA" | "CREDITO" | "VEHICULO" | "OTRO";
  nombre: string;
  detalle: string | null;
  moneda: "UF" | "CLP";
  valor: number;
  valor_fecha: string;
  persona_id: number | null; // null = de los dos (50/50)
  propiedad_id: number | null; // hipoteca: de que depto es
  cuotas_restantes: number | null;
  opcional: boolean;
  orden: number;
  activo: boolean;
  actualizado_en: string;
};

export type PatrimonioFoto = {
  periodo: string;
  uf: number;
  total: number;
  detalle: Record<string, number>;
  actualizado_en: string;
};

export type VSaldoCuenta = {
  id: number;
  nombre: string;
  tipo: TipoCuenta;
  saldo_inicial: number;
  saldo_fecha: string | null;
  saldo_actual: number | null; // null si nunca se cuadro
};

// vista v_caja_movimientos: cuanto mueve cada movimiento pagado en su cuenta (+ entra, - sale)
export type VCajaMovimiento = {
  id: string;
  cuenta_id: number;
  fecha_caja: string;
  periodo_caja: string;
  codigo: string;
  categoria: string;
  grupo: string;
  tipo_flujo: TipoFlujo;
  comentario: string | null;
  monto_caja: number;
};

export type Configuracion = {
  clave: string;
  valor: string;
};

export type Database = {
  public: {
    Tables: {
      categorias: {
        Row: Categoria;
        Insert: Partial<Categoria>;
        Update: Partial<Categoria>;
        Relationships: [];
      };
      cuentas: {
        Row: Cuenta;
        Insert: Partial<Cuenta>;
        Update: Partial<Cuenta>;
        Relationships: [];
      };
      personas: {
        Row: Persona;
        Insert: Partial<Persona>;
        Update: Partial<Persona>;
        Relationships: [];
      };
      propiedades: {
        Row: Propiedad;
        Insert: Partial<Propiedad>;
        Update: Partial<Propiedad>;
        Relationships: [];
      };
      movimientos: {
        Row: Movimiento;
        Insert: MovimientoInsert;
        Update: Partial<MovimientoUpdate>;
        Relationships: [];
      };
      presupuestos: {
        Row: Presupuesto;
        Insert: PresupuestoInsert;
        Update: Partial<PresupuestoInsert>;
        Relationships: [];
      };
      inversion_participantes: {
        Row: ParticipanteInversion;
        Insert: Partial<ParticipanteInversion>;
        Update: Partial<ParticipanteInversion>;
        Relationships: [];
      };
      inversion_movimientos: {
        Row: MovimientoInversion;
        Insert: MovimientoInversionInsert;
        Update: Partial<MovimientoInversionInsert>;
        Relationships: [];
      };
      fondos: {
        Row: Fondo;
        Insert: Partial<Fondo>;
        Update: Partial<Fondo>;
        Relationships: [];
      };
      fondos_movimientos: {
        Row: MovimientoFondo;
        Insert: MovimientoFondoInsert;
        Update: Partial<MovimientoFondoInsert>;
        Relationships: [];
      };
      inversion_activos: {
        Row: ActivoInversion;
        Insert: Partial<ActivoInversion> & { nombre: string };
        Update: Partial<ActivoInversion>;
        Relationships: [];
      };
      inversion_activo_movs: {
        Row: MovActivoInversion;
        Insert: MovActivoInversionInsert;
        Update: Partial<MovActivoInversionInsert>;
        Relationships: [];
      };
      inversion_cuotas: {
        Row: CuotaInversion;
        Insert: Omit<CuotaInversion, "id" | "creado_en" | "activo_id"> & { activo_id?: number | null };
        Update: Partial<Omit<CuotaInversion, "id" | "creado_en">>;
        Relationships: [];
      };
      patrimonio_items: {
        Row: PatrimonioItem;
        Insert: Partial<PatrimonioItem>;
        Update: Partial<PatrimonioItem>;
        Relationships: [];
      };
      patrimonio_fotos: {
        Row: PatrimonioFoto;
        Insert: Partial<PatrimonioFoto>;
        Update: Partial<PatrimonioFoto>;
        Relationships: [];
      };
      personal_cuentas: {
        Row: CuentaPersonal;
        Insert: Partial<CuentaPersonal>;
        Update: Partial<CuentaPersonal>;
        Relationships: [];
      };
      personal_categorias: {
        Row: CategoriaPersonal;
        Insert: Partial<CategoriaPersonal>;
        Update: Partial<CategoriaPersonal>;
        Relationships: [];
      };
      personal_movimientos: {
        Row: MovimientoPersonal;
        Insert: MovimientoPersonalInsert;
        Update: Partial<MovimientoPersonalInsert> & { actualizado_en?: string };
        Relationships: [];
      };
      auditoria: {
        Row: Auditoria;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      configuracion: {
        Row: Configuracion;
        Insert: Configuracion;
        Update: Partial<Configuracion>;
        Relationships: [];
      };
    };
    Views: {
      v_movimientos: {
        Row: VMovimiento;
        Relationships: [];
      };
      v_resumen_mensual: {
        Row: VResumenMensual;
        Relationships: [];
      };
      v_presupuesto_mes: {
        Row: VPresupuestoMes;
        Relationships: [];
      };
      v_deuda_tarjeta: {
        Row: VDeudaTarjeta;
        Relationships: [];
      };
      v_inversion_saldos: {
        Row: VInversionSaldo;
        Relationships: [];
      };
      v_saldo_cuentas: {
        Row: VSaldoCuenta;
        Relationships: [];
      };
      v_caja_movimientos: {
        Row: VCajaMovimiento;
        Relationships: [];
      };
      v_fondos_saldos: {
        Row: VFondoSaldo;
        Relationships: [];
      };
    };
    // funciones de la base de datos (14_fase1_operaciones_completas.sql): cada
    // una guarda una operacion completa o nada
    Functions: {
      registrar_movimiento: { Args: { p: RegistroMovimiento }; Returns: string };
      eliminar_movimiento: { Args: { p_id: string }; Returns: undefined };
      retirar_inversion: {
        Args: {
          p_activo: number;
          p_monto: number;
          p_fecha: string;
          p_comentario: string | null;
          p_participantes: number[];
          p_fondo_destino: number | null;
          p_a_cuenta: boolean;
        };
        Returns: undefined;
      };
      traspasar_inversion: {
        Args: { p_origen: number; p_destino: number; p_monto: number; p_fecha: string; p_comentario: string | null };
        Returns: undefined;
      };
      actualizar_valor_inversion: {
        Args: { p_activo: number; p_valor_nuevo: number; p_fecha: string; p_comentario: string | null };
        Returns: number;
      };
      agregar_saldo_inversion: {
        Args: {
          p_activo: number;
          p_fecha: string;
          p_comentario: string | null;
          p_asignaciones: { participante_id: number; monto: number }[];
        };
        Returns: undefined;
      };
      eliminar_operacion_inversion: { Args: { p_op: string }; Returns: undefined };
      retirar_fondo: {
        Args: { p_fondo: number; p_monto: number; p_fecha: string; p_comentario: string | null };
        Returns: undefined;
      };
      crear_fondo: { Args: { p_nombre: string }; Returns: number };
      mover_a_personal: {
        Args: { p_mov: string; p_categoria: number; p_cuenta: number | null; p_estado: EstadoMov };
        Returns: undefined;
      };
      pagar_tarjeta: {
        Args: { p_tarjeta: number; p_fecha: string; p_monto: number; p_compras: string[]; p_ajuste: boolean };
        Returns: { pago: string; compras: number; suma: number; diferencia: number };
      };
      cuadrar_cuenta: {
        Args: { p_cuenta: number; p_saldo_real: number; p_fecha: string; p_tipo: "INICIAL" | "GASTO" | "AJUSTE" };
        Returns: number;
      };
      ping: { Args: Record<string, never>; Returns: number };
    };
  };
};
